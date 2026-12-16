import { Connection, PublicKey } from "@solana/web3.js";
import { apiUrl } from "./apiClient";

export const SOLANA_USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

function toAbsoluteUrl(path: string): string {
  const resolved = apiUrl(path);
  if (resolved.startsWith("http://") || resolved.startsWith("https://")) {
    return resolved;
  }
  if (typeof window !== "undefined" && window.location?.origin) {
    return new URL(resolved, window.location.origin).toString();
  }
  return resolved;
}

/**
 * Backend-proxied Solana JSON-RPC endpoint.
 * Keeps provider RPC URLs and API keys strictly server-side so they never
 * appear in the browser bundle, Network tab, or DevTools console.
 */
export function getSolanaRpcEndpoint(): string {
  return toAbsoluteUrl("/rpc/solana");
}

/**
 * Backend-proxied Solana DAS (Digital Asset Standard) endpoint.
 */
export function getSolanaDasEndpoint(): string {
  return toAbsoluteUrl("/rpc/solana/das");
}

/**
 * WebSocket endpoint for Solana subscriptions.
 * Falls back to the public Solana mainnet WebSocket rather than exposing any
 * hardcoded private API keys in source code.
 */
export function getSolanaWsEndpoint(): string {
  const raw = import.meta.env.VITE_SOLANA_WS_RPC as string | undefined;
  const cleaned = raw?.replace(/^['"]|['"]$/g, "").trim();
  return cleaned || "wss://api.mainnet-beta.solana.com";
}

let mainnetConnection: Connection | null = null;
let devnetConnection: Connection | null = null;

/**
 * Returns a shared singleton Solana Connection for the requested cluster.
 */
export function getSolanaConnection(
  cluster: "mainnet-beta" | "devnet" = "mainnet-beta"
): Connection {
  if (cluster === "devnet") {
    if (!devnetConnection) {
      const devnetRpc =
        (import.meta.env.VITE_GETEQUITY_SOLANA_DEVNET_RPC as string | undefined)
          ?.replace(/^['"]|['"]$/g, "")
          .trim() || "https://api.devnet.solana.com";
      devnetConnection = new Connection(devnetRpc, {
        commitment: "confirmed",
        disableRetryOnRateLimit: true,
      });
    }
    return devnetConnection;
  }

  if (!mainnetConnection) {
    mainnetConnection = new Connection(getSolanaRpcEndpoint(), {
      commitment: "confirmed",
      wsEndpoint: getSolanaWsEndpoint(),
      disableRetryOnRateLimit: true,
    });
  }
  return mainnetConnection;
}

// ── Client-side USDC balance cache & in-flight deduplication ─────────────────

const BALANCE_TTL_MS = 15_000;
const usdcBalanceCache = new Map<string, { value: number; expiresAt: number }>();
const usdcInFlight = new Map<string, Promise<number>>();

export function invalidateSolanaBalanceCache(ownerAddress?: string): void {
  if (ownerAddress) {
    usdcBalanceCache.delete(ownerAddress);
  } else {
    usdcBalanceCache.clear();
  }
}

/**
 * Fetches a Solana wallet's USDC SPL balance with 15s TTL caching and
 * in-flight request deduplication so multiple components (Balance, TotalBalance,
 * SaveRegular, etc.) don't fire duplicate RPC requests simultaneously.
 */
export async function fetchSolanaUsdcBalance(
  ownerAddress: string,
  forceRefresh = false
): Promise<number> {
  if (!forceRefresh) {
    const cached = usdcBalanceCache.get(ownerAddress);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    const pending = usdcInFlight.get(ownerAddress);
    if (pending) {
      return pending;
    }
  }

  const request = (async () => {
    const connection = getSolanaConnection("mainnet-beta");
    const owner = new PublicKey(ownerAddress);
    const usdcMint = new PublicKey(SOLANA_USDC_MINT);
    const resp = await connection.getParsedTokenAccountsByOwner(owner, {
      mint: usdcMint,
    });
    const uiBalance = resp.value.reduce((sum, acc: any) => {
      const amt = acc?.account?.data?.parsed?.info?.tokenAmount?.uiAmount ?? 0;
      return sum + Number(amt || 0);
    }, 0);

    usdcBalanceCache.set(ownerAddress, {
      value: uiBalance,
      expiresAt: Date.now() + BALANCE_TTL_MS,
    });
    return uiBalance;
  })().finally(() => {
    usdcInFlight.delete(ownerAddress);
  });

  usdcInFlight.set(ownerAddress, request);
  return request;
}

