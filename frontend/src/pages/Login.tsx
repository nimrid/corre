import { usePrivy, useSigners } from "@privy-io/react-auth";
import { Loader2 } from "lucide-react";
import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";

const ALLOWED_REDIRECT_ORIGINS = new Set<string>([
  "https://chatgpt.com",
  "https://chat.openai.com",
  "https://claude.ai",
  "https://corre.bond",
  "https://app.corre.bond",
]);

function getValidatedRedirectUri(rawUri: string | null): URL | null {
  if (!rawUri) return null;
  try {
    const parsed = new URL(rawUri);
    if (ALLOWED_REDIRECT_ORIGINS.has(parsed.origin)) {
      return parsed;
    }
    if (
      import.meta.env.DEV &&
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function getPostLoginDestination(): string {
  try {
    const returnTo = sessionStorage.getItem("corre_return_to");
    if (returnTo) {
      sessionStorage.removeItem("corre_return_to");
      if (
        returnTo.startsWith("/") &&
        !returnTo.startsWith("//") &&
        !returnTo.startsWith("/login")
      ) {
        return returnTo;
      }
    }
  } catch {
    // Ignore storage errors in private browsing
  }
  return "/home";
}

/**
 * Dedicated OAuth Login page for ChatGPT / Claude MCP connector.
 *
 * Flow:
 * 1. ChatGPT redirects user here with ?redirect_uri=...&state=...
 * 2. We store the OAuth params in sessionStorage (they survive Privy's login flow)
 * 3. We auto-trigger Privy login if user isn't authenticated
 * 4. Once authenticated, we delegate the agent signer (so in-chat signing works
 *    without a separate "Authorize Agent" step), then redirect back to ChatGPT
 */
const Login = () => {
  const { ready, authenticated, login, getAccessToken, user } = usePrivy();
  const { addSigners } = useSigners();
  const navigate = useNavigate();
  const loginTriggered = useRef(false);
  const redirectTriggered = useRef(false);

  // Step 1: On mount, persist validated OAuth params so they survive Privy redirects
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const rawRedirectUri = params.get("redirect_uri");
    const validatedRedirectUri = getValidatedRedirectUri(rawRedirectUri);
    const state = params.get("state");

    if (validatedRedirectUri) {
      sessionStorage.setItem("oauth_redirect_uri", validatedRedirectUri.toString());
    } else if (rawRedirectUri) {
      sessionStorage.removeItem("oauth_redirect_uri");
    }
    if (state) {
      sessionStorage.setItem("oauth_state", state);
    }
  }, []);

  // Step 2: Auto-trigger Privy login if not authenticated
  useEffect(() => {
    if (ready && !authenticated && !loginTriggered.current) {
      loginTriggered.current = true;
      login();
    }
  }, [ready, authenticated, login]);

  // Step 3: Once authenticated, delegate the agent signer, then redirect back to ChatGPT
  useEffect(() => {
    if (!ready || !authenticated) return;
    if (redirectTriggered.current) return;
    redirectTriggered.current = true;

    const rawRedirectUri =
      new URLSearchParams(window.location.search).get("redirect_uri") ||
      sessionStorage.getItem("oauth_redirect_uri");
    const validatedRedirectUrl = getValidatedRedirectUri(rawRedirectUri);
    const state =
      new URLSearchParams(window.location.search).get("state") ||
      sessionStorage.getItem("oauth_state");

    if (!validatedRedirectUrl) {
      sessionStorage.removeItem("oauth_redirect_uri");
    }

    // Delegate the server-side agent signer to the user's embedded Solana wallet so
    // in-chat transactions can be signed without the separate "Authorize Agent" button.
    // Best-effort: never block the OAuth redirect if delegation fails (e.g. user
    // dismisses the prompt) — they can still authorize later from the web app.
    const ensureAgentDelegated = async () => {
      try {
        const signerId = import.meta.env.VITE_PRIVY_SIGNER_ID as string | undefined;
        if (!signerId || typeof addSigners !== "function") return;

        const solWallet = user?.linkedAccounts?.find(
          (a: any) =>
            (a.type === "wallet" || a.type === "solana") &&
            (a.chainType === "solana" ||
              a.chain_type === "solana" ||
              (a.address && !a.address.startsWith("0x"))) &&
            a.walletClientType === "privy"
        );

        if (!solWallet || (solWallet as any).delegated === true) return;

        await addSigners({
          address: (solWallet as any).address,
          signers: [{ signerId }],
        });
      } catch (err) {
        console.warn("[Login] Agent delegation skipped:", err);
      }
    };

    const finishRedirect = async () => {
      await ensureAgentDelegated();

      if (validatedRedirectUrl && state) {
        try {
          const token = await getAccessToken();
          sessionStorage.removeItem("oauth_redirect_uri");
          sessionStorage.removeItem("oauth_state");

          if (token) {
            validatedRedirectUrl.searchParams.set("code", token);
            validatedRedirectUrl.searchParams.set("state", state);
            window.location.href = validatedRedirectUrl.toString();
          } else {
            navigate(getPostLoginDestination(), { replace: true });
          }
        } catch {
          sessionStorage.removeItem("oauth_redirect_uri");
          sessionStorage.removeItem("oauth_state");
          navigate(getPostLoginDestination(), { replace: true });
        }
      } else {
        sessionStorage.removeItem("oauth_redirect_uri");
        sessionStorage.removeItem("oauth_state");
        // No valid OAuth params — normal login, go to saved destination or dashboard
        navigate(getPostLoginDestination(), { replace: true });
      }
    };

    void finishRedirect();
  }, [ready, authenticated, getAccessToken, addSigners, user, navigate]);

  return (
    <main className="min-h-screen flex items-center justify-center bg-brand-bg text-foreground px-4 py-12">
      <div className="w-full max-w-md bg-card border border-border rounded-2xl p-8 text-center space-y-5">
        <img
          src="/corre_logo.png"
          alt="Corre"
          className="w-11 h-11 mx-auto rounded-xl object-contain"
        />
        <div className="space-y-2">
          <h1 className="font-serif text-3xl font-normal tracking-tight text-foreground">
            Connecting to Corre
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Signing you in and authorizing your AI co-pilot with Privy. You'll be redirected back automatically.
          </p>
        </div>

        <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground pt-1">
          <Loader2 className="h-4 w-4 animate-spin text-foreground" aria-hidden="true" />
          <span>Authenticating...</span>
        </div>

        {ready && !authenticated && (
          <div className="pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => login()}
              className="rounded-full px-5"
            >
              Open sign-in modal
            </Button>
          </div>
        )}
      </div>
    </main>
  );
};

export default Login;
