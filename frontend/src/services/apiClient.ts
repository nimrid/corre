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

export const apiFetch = async (
  path: string,
  init?: RequestInit,
): Promise<Response> => {
  const headers = new Headers(init?.headers);

  if (!headers.has("Authorization") && authTokenProvider) {
    try {
      const token = await authTokenProvider();
      if (token) {
        headers.set("Authorization", `Bearer ${token}`);
      }
    } catch {
      // Proceed without token; if the route requires auth, 401 handler triggers reconnect modal
    }
  }

  const response = await fetch(apiUrl(path), {
    ...init,
    headers,
  });

  // Dispatch custom event on 401 so session monitor can trigger reconnect modal
  // Skip PAJ Ramp endpoints: an expired PAJ token must not log the user out of Privy
  const normalisedPath = path.startsWith("/") ? path : `/${path}`;
  if (response.status === 401 && !normalisedPath.startsWith("/paj-ramp")) {
    window.dispatchEvent(
      new CustomEvent("api:unauthorized", { detail: { status: 401 } }),
    );
  }

  return response;
};
