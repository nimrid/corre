import { usePrivy, useSigners } from "@privy-io/react-auth";
import { Loader2 } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";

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
  const loginTriggered = useRef(false);
  const redirectTriggered = useRef(false);

  // Step 1: On mount, persist OAuth params so they survive Privy redirects
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const redirectUri = params.get("redirect_uri");
    const state = params.get("state");

    if (redirectUri) {
      sessionStorage.setItem("oauth_redirect_uri", redirectUri);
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

    const redirectUri =
      new URLSearchParams(window.location.search).get("redirect_uri") ||
      sessionStorage.getItem("oauth_redirect_uri");
    const state =
      new URLSearchParams(window.location.search).get("state") ||
      sessionStorage.getItem("oauth_state");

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

      if (redirectUri && state) {
        try {
          const token = await getAccessToken();
          sessionStorage.removeItem("oauth_redirect_uri");
          sessionStorage.removeItem("oauth_state");

          if (token) {
            const separator = redirectUri.includes("?") ? "&" : "?";
            window.location.href = `${redirectUri}${separator}code=${encodeURIComponent(token)}&state=${encodeURIComponent(state)}`;
          } else {
            window.location.href = "/home";
          }
        } catch {
          sessionStorage.removeItem("oauth_redirect_uri");
          sessionStorage.removeItem("oauth_state");
          window.location.href = "/home";
        }
      } else {
        // No OAuth params — normal login, go to dashboard
        window.location.href = "/home";
      }
    };

    void finishRedirect();
  }, [ready, authenticated, getAccessToken, addSigners, user]);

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
