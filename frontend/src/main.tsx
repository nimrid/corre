import "./polyfills";
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

// Auto-recover from stale dynamic chunk imports when a new build is deployed mid-session
// Guarded with sessionStorage to prevent infinite reload loops if a chunk persistently fails.
window.addEventListener("vite:preloadError", (event) => {
  const RELOAD_KEY = "corre_preload_reload_at";
  const now = Date.now();
  const lastReload = Number(sessionStorage.getItem(RELOAD_KEY) || "0");
  if (now - lastReload < 30_000) {
    console.warn("Chunk load failed again within 30s; skipping auto-reload to prevent loop.", event);
    return;
  }
  sessionStorage.setItem(RELOAD_KEY, String(now));
  console.warn("New version detected or chunk load failed. Reloading to update...", event);
  window.location.reload();
});

// Clean up any lingering caching/OneSignal service workers while preserving our zero-cache /push-sw.js
export const swCleanupPromise: Promise<void> =
  typeof window !== "undefined" && "serviceWorker" in navigator
    ? navigator.serviceWorker
        .getRegistrations()
        .then(async (registrations) => {
          await Promise.all(
            registrations.map((registration) => {
              const scriptURL =
                registration.active?.scriptURL ||
                registration.installing?.scriptURL ||
                registration.waiting?.scriptURL ||
                "";
              if (!scriptURL.endsWith("/push-sw.js")) {
                return registration.unregister().catch(() => {});
              }
              return Promise.resolve();
            }),
          );
        })
        .catch(() => {})
    : Promise.resolve();

if (typeof window !== "undefined") {
  (
    window as Window & { __correSwCleanupPromise?: Promise<void> }
  ).__correSwCleanupPromise = swCleanupPromise;

  if ("caches" in window) {
    caches
      .keys()
      .then((names) => {
        for (const name of names) {
          if (
            name.includes("workbox") ||
            name.includes("html-cache") ||
            name.includes("static-resources") ||
            name.includes("image-cache")
          ) {
            caches.delete(name).catch(() => {});
          }
        }
      })
      .catch(() => {});
  }
}

import { PrivyProvider, type PrivyClientConfig } from "@privy-io/react-auth";
import React from "react";
import { base, lisk } from "viem/chains";
import { arc } from "./config/arcChain";
import { createSolanaRpc, createSolanaRpcSubscriptions } from "@solana/kit";
import { getSolanaRpcEndpoint, getSolanaWsEndpoint } from "./services/solanaRpc";

type SolanaRpcEntry = NonNullable<
  NonNullable<NonNullable<PrivyClientConfig["solana"]>["rpcs"]>["solana:mainnet"]
>;

const PRIVY_APP_ID = import.meta.env.VITE_PRIVY_APP_ID;
const SOLANA_HTTP_RPC = getSolanaRpcEndpoint();
const SOLANA_WS_RPC = getSolanaWsEndpoint();
const SOLANA_DEVNET_HTTP_RPC =
  import.meta.env.VITE_GETEQUITY_SOLANA_DEVNET_RPC ||
  "https://api.devnet.solana.com";
const SOLANA_DEVNET_WS_RPC =
  import.meta.env.VITE_GETEQUITY_SOLANA_WS_RPC ||
  "wss://api.devnet.solana.com";

if (!PRIVY_APP_ID) {
  throw new Error("VITE_PRIVY_APP_ID is not set. Please define it in frontend/.env");
}

createRoot(document.getElementById("root")!).render(
  (
    <PrivyProvider
      appId={PRIVY_APP_ID}
      config={{
        appearance: {walletChainType: 'ethereum-and-solana'},
        embeddedWallets: {
          ethereum: { createOnLogin: "users-without-wallets" },
          solana: { createOnLogin: "users-without-wallets" },
        },
        solana: {
          rpcs: {
            "solana:mainnet": {
              rpc: createSolanaRpc(SOLANA_HTTP_RPC) as unknown as SolanaRpcEntry["rpc"],
              rpcSubscriptions: createSolanaRpcSubscriptions(SOLANA_WS_RPC) as unknown as SolanaRpcEntry["rpcSubscriptions"],
            },
            "solana:devnet": {
              rpc: createSolanaRpc(SOLANA_DEVNET_HTTP_RPC) as unknown as SolanaRpcEntry["rpc"],
              rpcSubscriptions: createSolanaRpcSubscriptions(SOLANA_DEVNET_WS_RPC) as unknown as SolanaRpcEntry["rpcSubscriptions"],
            },
          },
        },
        defaultChain: base,
        supportedChains: [base, lisk, arc],
      }}
    >
      <App />
    </PrivyProvider>
  ) as React.ReactNode
);
