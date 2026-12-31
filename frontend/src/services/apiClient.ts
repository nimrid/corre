/**
 * apiClient.ts
 *
 * HOW ROUTING WORKS:
 *
 *  LOCAL DEV (Vite dev server running):
 *    - All apiFetch("/transactions") calls go to "/api/transactions"
 *    - Vite proxy rewrites "/api/*" → "http://localhost:4000/*"  (strips /api prefix)
 *    - So the backend at :4000 receives /transactions — correct ✓
 *
 *  PRODUCTION (static build hosted on Render / CDN):
 *    - No Vite proxy exists in production; the app is just static HTML/JS
 *    - VITE_BACKEND_URL is baked in at build time to the backend origin
 *      e.g. "https://defi-corre.onrender.com"
 *    - apiFetch("/transactions") calls "https://defi-corre.onrender.com/transactions"
 *    - The backend receives /transactions — correct ✓
 */

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL as string | undefined;

type AuthTokenProvider = () => Promise<string | null>;
let authTokenProvider: AuthTokenProvider | null = null;

/**
 * Registers the active Privy `getAccessToken` callback so every `apiFetch`
 * automatically attaches `Authorization: Bearer <token>`.
 */
export const setAuthTokenProvider = (provider: AuthTokenProvider | null): void => {
  authTokenProvider = provider;
};

/**
 * Returns a full URL for the given API path.
 *
 * - In dev (VITE_BACKEND_URL is localhost or absent): use the Vite proxy via /api prefix.
 * - In production (VITE_BACKEND_URL is a real https:// URL): call the backend directly,
 *   with NO /api prefix because the backend routes are registered at root level.
 */
export const apiUrl = (path: string): string => {
  const normalised = path.startsWith("/") ? path : `/${path}`;

  // Production: absolute URL to the backend origin (no /api prefix needed)
  if (BACKEND_URL && !BACKEND_URL.includes("localhost")) {
    return `${BACKEND_URL.replace(/\/$/, "")}${normalised}`;
  }

  // Development: Vite proxy rewrites /api/* → backend/* (strips the /api prefix)
  return `/api${normalised}`;
};

async function resolveAuthToken(): Promise<string | null> {
  if (!authTokenProvider) return null;
  try {
    const token = await authTokenProvider();
    if (token) return token;
  } catch {
    // Retry once below
  }
  // Privy can briefly return null immediately after login while the JWT settles
  await new Promise((r) => setTimeout(r, 250));
  try {
    return (await authTokenProvider?.()) ?? null;
  } catch {
    return null;
  }
}

export const apiFetch = async (
  path: string,
  init?: RequestInit,
): Promise<Response> => {
  const headers = new Headers(init?.headers);
  const hadExplicitAuth = headers.has("Authorization");

  if (!hadExplicitAuth && authTokenProvider) {
    const token = await resolveAuthToken();
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
  }

  let response = await fetch(apiUrl(path), {
    ...init,
    headers,
  });

  const normalisedPath = path.startsWith("/") ? path : `/${path}`;
  const isThirdPartyProxy =
    normalisedPath.startsWith("/paj-ramp") ||
    normalisedPath.startsWith("/market") ||
    normalisedPath.startsWith("/lulo") ||
    normalisedPath.startsWith("/rpc");

  // On a 401 from a Privy-protected route, retry once with a freshly resolved token
  // before treating the session as expired (prevents post-login JWT race lockouts).
  if (
    response.status === 401 &&
    !hadExplicitAuth &&
    authTokenProvider &&
    !isThirdPartyProxy
  ) {
    await new Promise((r) => setTimeout(r, 350));
    try {
      const freshToken = await authTokenProvider();
      if (freshToken) {
        const retryHeaders = new Headers(init?.headers);
        retryHeaders.set("Authorization", `Bearer ${freshToken}`);
        response = await fetch(apiUrl(path), {
          ...init,
          headers: retryHeaders,
        });
      }
    } catch {
      // Fall through to 401 handling below
    }
  }

  // Dispatch custom event on persistent 401 so session monitor can trigger reconnect modal
  // Skip third-party proxy endpoints so an upstream API key error never logs the user out of Privy
  if (response.status === 401 && !isThirdPartyProxy) {
    console.warn(`[apiClient] Persistent 401 on ${normalisedPath} — locking session.`);
    window.dispatchEvent(
      new CustomEvent("api:unauthorized", {
        detail: { status: 401, path: normalisedPath },
      }),
    );
  }

  return response;
};
