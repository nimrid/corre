import { usePrivy } from "@privy-io/react-auth";
import { Loader2, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useAgentDelegation } from "@/hooks/useAgentDelegation";
import { apiFetch } from "@/services/apiClient";

const ALLOWED_REDIRECT_ORIGINS = new Set<string>([
  "https://chatgpt.com",
  "https://chat.openai.com",
  "https://claude.ai",
  "https://corre.bond",
  "https://app.corre.bond",
]);

const OAUTH_STORAGE_KEYS = {
  redirectUri: "oauth_redirect_uri",
  state: "oauth_state",
  codeChallenge: "oauth_code_challenge",
  codeChallengeMethod: "oauth_code_challenge_method",
  clientId: "oauth_client_id",
} as const;

interface OAuthFlowParams {
  redirectUri: string;
  redirectHost: string;
  state: string | null;
  codeChallenge: string | null;
  codeChallengeMethod: string | null;
  clientId: string | null;
}

function getValidatedRedirectUri(rawUri: string | null): URL | null {
  if (!rawUri) return null;
  try {
    const parsed = new URL(rawUri);
    if (parsed.username || parsed.password) {
      return null;
    }
    if (parsed.protocol === "https:" && ALLOWED_REDIRECT_ORIGINS.has(parsed.origin)) {
      return parsed;
    }
    if (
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

function clearOAuthStorage(): void {
  try {
    for (const key of Object.values(OAUTH_STORAGE_KEYS)) {
      sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors in private browsing
  }
}

function resolveInitialOAuthParams(): OAuthFlowParams | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const urlRedirectUri = params.get("redirect_uri");

    if (urlRedirectUri !== null) {
      const validated = getValidatedRedirectUri(urlRedirectUri);
      if (!validated) {
        clearOAuthStorage();
        return null;
      }

      const state = params.get("state");
      const codeChallenge = params.get("code_challenge");
      const codeChallengeMethod = params.get("code_challenge_method");
      const clientId = params.get("client_id");

      sessionStorage.setItem(OAUTH_STORAGE_KEYS.redirectUri, urlRedirectUri);
      if (state) sessionStorage.setItem(OAUTH_STORAGE_KEYS.state, state);
      else sessionStorage.removeItem(OAUTH_STORAGE_KEYS.state);

      if (codeChallenge) sessionStorage.setItem(OAUTH_STORAGE_KEYS.codeChallenge, codeChallenge);
      else sessionStorage.removeItem(OAUTH_STORAGE_KEYS.codeChallenge);

      if (codeChallengeMethod) {
        sessionStorage.setItem(OAUTH_STORAGE_KEYS.codeChallengeMethod, codeChallengeMethod);
      } else {
        sessionStorage.removeItem(OAUTH_STORAGE_KEYS.codeChallengeMethod);
      }

      if (clientId) sessionStorage.setItem(OAUTH_STORAGE_KEYS.clientId, clientId);
      else sessionStorage.removeItem(OAUTH_STORAGE_KEYS.clientId);

      return {
        redirectUri: urlRedirectUri,
        redirectHost: validated.host,
        state,
        codeChallenge,
        codeChallengeMethod,
        clientId,
      };
    }

    const storedRedirectUri = sessionStorage.getItem(OAUTH_STORAGE_KEYS.redirectUri);
    const validatedStored = getValidatedRedirectUri(storedRedirectUri);
    if (!validatedStored || !storedRedirectUri) {
      clearOAuthStorage();
      return null;
    }

    return {
      redirectUri: storedRedirectUri,
      redirectHost: validatedStored.host,
      state: sessionStorage.getItem(OAUTH_STORAGE_KEYS.state),
      codeChallenge: sessionStorage.getItem(OAUTH_STORAGE_KEYS.codeChallenge),
      codeChallengeMethod: sessionStorage.getItem(OAUTH_STORAGE_KEYS.codeChallengeMethod),
      clientId: sessionStorage.getItem(OAUTH_STORAGE_KEYS.clientId),
    };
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
 * Dedicated OAuth Login & Consent page for ChatGPT / Claude MCP connectors.
 *
 * Flow:
 * 1. Client redirects user here with ?redirect_uri=...&state=...&code_challenge=...
 * 2. OAuth + PKCE params are persisted in sessionStorage across Privy's login flow
 * 3. Once authenticated, the user sees an explicit consent card showing the target host
 * 4. On Approve & continue, the backend mints a single-use opaque authorization code
 *    bound to the Privy session and PKCE challenge, then redirects back with ?code=...
 */
const Login = () => {
  const { ready, authenticated, login } = usePrivy();
  const { ensureAgentDelegated } = useAgentDelegation();
  const navigate = useNavigate();
  const loginTriggered = useRef(false);
  const redirectTriggered = useRef(false);

  const [oauthParams] = useState<OAuthFlowParams | null>(() => resolveInitialOAuthParams());
  const [approving, setApproving] = useState(false);
  const [consentError, setConsentError] = useState<string | null>(null);

  // Auto-trigger Privy login if not authenticated
  useEffect(() => {
    if (ready && !authenticated && !loginTriggered.current) {
      loginTriggered.current = true;
      login();
    }
  }, [ready, authenticated, login]);

  // When authenticated with NO valid OAuth redirectUri, follow normal post-login redirect
  useEffect(() => {
    if (!ready || !authenticated) return;
    if (oauthParams) return;
    if (redirectTriggered.current) return;
    redirectTriggered.current = true;

    const finishNormalLogin = async () => {
      await ensureAgentDelegated({ silent: true });
      clearOAuthStorage();
      navigate(getPostLoginDestination(), { replace: true });
    };

    void finishNormalLogin();
  }, [ready, authenticated, oauthParams, ensureAgentDelegated, navigate]);

  const handleApprove = async () => {
    if (!oauthParams || approving) return;
    setApproving(true);
    setConsentError(null);

    try {
      await ensureAgentDelegated({ silent: true });

      const response = await apiFetch("/oauth/code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          redirectUri: oauthParams.redirectUri,
          codeChallenge: oauthParams.codeChallenge ?? undefined,
          codeChallengeMethod: oauthParams.codeChallengeMethod ?? undefined,
          clientId: oauthParams.clientId ?? undefined,
          state: oauthParams.state ?? undefined,
        }),
      });

      if (!response.ok) {
        let message = "Unable to authorize connection. Please try again.";
        try {
          const errBody = (await response.json()) as { error_description?: string; error?: string };
          message = errBody.error_description || errBody.error || message;
        } catch {
          // Ignore non-JSON error body
        }
        setConsentError(message);
        setApproving(false);
        return;
      }

      const data = (await response.json()) as { code?: string };
      if (!data.code) {
        setConsentError("Authorization server did not return an authorization code.");
        setApproving(false);
        return;
      }

      clearOAuthStorage();
      const separator = oauthParams.redirectUri.includes("?") ? "&" : "?";
      const stateQuery = oauthParams.state
        ? `&state=${encodeURIComponent(oauthParams.state)}`
        : "";
      window.location.href = `${oauthParams.redirectUri}${separator}code=${encodeURIComponent(data.code)}${stateQuery}`;
    } catch {
      setConsentError("Network error while authorizing connection. Please try again.");
      setApproving(false);
    }
  };

  const handleCancel = () => {
    if (!oauthParams || approving) return;
    clearOAuthStorage();
    const separator = oauthParams.redirectUri.includes("?") ? "&" : "?";
    const stateQuery = oauthParams.state
      ? `&state=${encodeURIComponent(oauthParams.state)}`
      : "";
    window.location.href = `${oauthParams.redirectUri}${separator}error=access_denied${stateQuery}`;
  };

  // Authenticated with valid OAuth redirectUri -> render Bone White OAuth consent card
  if (ready && authenticated && oauthParams) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-brand-bg text-foreground px-4 py-12">
        <div className="w-full max-w-md bg-card border border-border rounded-2xl p-8 space-y-6 shadow-sm">
          <div className="text-center space-y-3">
            <img
              src="/corre_logo.png"
              alt="Corre"
              className="w-11 h-11 mx-auto rounded-xl object-contain"
            />
            <div className="space-y-1.5">
              <h1 className="font-serif text-3xl font-normal tracking-tight text-foreground">
                Authorize Corre MCP
              </h1>
              <p className="text-sm text-muted-foreground leading-relaxed">
                <span className="font-mono text-xs px-2 py-0.5 rounded-md bg-secondary text-foreground border border-border">
                  {oauthParams.redirectHost}
                </span>{" "}
                is requesting access to your Corre account.
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-secondary/50 border border-border p-4 space-y-2 text-left">
            <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              <ShieldCheck className="h-4 w-4 text-foreground" aria-hidden="true" />
              <span>Permissions requested</span>
            </div>
            <p className="text-sm text-foreground leading-relaxed">
              View balances, prepare &amp; authorize transactions via Corre MCP
            </p>
          </div>

          {consentError && (
            <div
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive"
            >
              {consentError}
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={handleCancel}
              disabled={approving}
              className="flex-1 rounded-full"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleApprove}
              disabled={approving}
              className="flex-1 rounded-full"
            >
              {approving ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
                  Authorizing...
                </>
              ) : (
                "Approve & continue"
              )}
            </Button>
          </div>
        </div>
      </main>
    );
  }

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
