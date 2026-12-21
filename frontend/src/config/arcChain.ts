import { defineChain, createPublicClient, http } from "viem";
import { apiUrl } from "@/services/apiClient";

export const ARC_CHAIN_ID = 5042;
export const ARC_TESTNET_CHAIN_ID = 5042002;

/**
 * PAJ Ramp & Arc Ecosystem registered USDC contract address / mint identifier.
 */
export const ARC_USDC_MINT = "0x3600000000000000000000000000000000000000";

/**
 * Resolve the active Arc RPC endpoint via the backend proxy (`/rpc/arc`),
 * keeping provider API keys (e.g. Alchemy) strictly server-side.
 */
export const getArcRpcUrl = (): string => {
  const path = apiUrl("/rpc/arc");
  if (path.startsWith("http://") || path.startsWith("https://")) {
    return path;
  }
  if (typeof window !== "undefined" && window.location?.origin) {
    return `${window.location.origin}${path}`;
  }
  return "https://rpc.mainnet.arc.io";
};

/**
 * Arc Mainnet
 * Enterprise-grade stablecoin-native Layer-1 blockchain built by Circle.
 * Uses USDC natively as its gas token.
 */
export const arc = defineChain({
  id: ARC_CHAIN_ID,
  name: "Arc",
  network: "arc",
  nativeCurrency: {
    name: "USD Coin",
    symbol: "USDC",
    decimals: 18,
  },
  rpcUrls: {
    default: {
      http: [getArcRpcUrl()],
    },
    public: {
      http: [getArcRpcUrl(), "https://rpc.mainnet.arc.io"],
    },
  },
  blockExplorers: {
    default: {
      name: "ArcScan",
      url: "https://explorer.arc.io",
    },
  },
});

/**
 * Create a dedicated Viem public client configured with the active Arc RPC URL.
 */
export const getArcPublicClient = () => {
  return createPublicClient({
    chain: arc,
    transport: http(getArcRpcUrl()),
  });
};
