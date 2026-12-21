import { useEffect, useMemo, useState } from "react";
import type { TokenDetails } from "./stockDetailsUtils";
import { fetchSolanaUsdcBalance, getSolanaConnection } from "@/services/solanaRpc";

interface WalletLike {
  address?: string;
  walletClientType?: string;
  chainType?: string;
  chain?: string;
}

interface LinkedAccountLike {
  type?: string;
  chainType?: string;
  chain?: string;
  address?: string;
}

interface ParsedTokenAccountInfo {
  info?: {
    tokenAmount?: {
      uiAmount?: number | null;
    };
  };
}

/**
 * Fetches the user's exact on-chain token balance (shares) and their
 * USDC balance from Solana mainnet via the backend RPC proxy.
 * Uses stable primitive dependencies so 30s price polling doesn't re-trigger RPC calls.
 */
export function useHoldings(
  token: TokenDetails | null,
  user: { id: string; linkedAccounts?: ReadonlyArray<object> } | null,
  wallets: ReadonlyArray<WalletLike>,
  mint: string | undefined,
) {
  const [userShares, setUserShares] = useState<string | null>(null);
  const [sharesLoading, setSharesLoading] = useState(false);
  const [usdcBalance, setUsdcBalance] = useState<string | null>(null);
  const [usdcBalanceRaw, setUsdcBalanceRaw] = useState<number | null>(null);

  const tokenAddress = token?.address;
  const userId = user?.id;

  // Derive a stable owner address string so array reference changes in `wallets`
  // don't re-trigger RPC balance fetches on every render.
  const resolvedOwnerAddress = useMemo(() => {
    const solWallet = wallets.find(
      (w) =>
        w.walletClientType === "solana" ||
        w.chainType === "solana" ||
        w.chain === "solana",
    );

    if (solWallet?.address) {
      return solWallet.address;
    }

    if (user?.linkedAccounts) {
      const linkedSolana = user.linkedAccounts.find((a) => {
        const acc = a as LinkedAccountLike;
        return (
          (acc.type === "wallet" || acc.type === "smart_wallet") &&
          (acc.chainType === "solana" || acc.chain === "solana")
        );
      }) as LinkedAccountLike | undefined;
      if (linkedSolana?.address) {
        return linkedSolana.address;
      }
    }

    return undefined;
  }, [wallets, user?.linkedAccounts]);

  useEffect(() => {
    let cancelled = false;

    const fetchHoldings = async () => {
      try {
        if (!tokenAddress || !userId) return;

        setSharesLoading(true);

        const ownerAddress = resolvedOwnerAddress;

        if (!ownerAddress) {
          if (!cancelled) {
            setUserShares(null);
            setUsdcBalance(null);
            setUsdcBalanceRaw(null);
            setSharesLoading(false);
          }
          return;
        }

        // Fetch on-chain balances via the shared backend-proxied RPC connection
        try {
          const { PublicKey } = await import("@solana/web3.js");
          const connection = getSolanaConnection("mainnet-beta");

          const owner = new PublicKey(ownerAddress);
          const TOKEN_MINT_PK = new PublicKey(tokenAddress);

          const [usdcUi, tokenResp] = await Promise.all([
            fetchSolanaUsdcBalance(ownerAddress),
            connection.getParsedTokenAccountsByOwner(owner, { mint: TOKEN_MINT_PK }),
          ]);

          if (cancelled) return;

          setUsdcBalance(Number(usdcUi).toLocaleString(undefined, { maximumFractionDigits: 4 }));
          setUsdcBalanceRaw(usdcUi);

          // Aggregate Token balance (shares)
          const tokenUi = tokenResp.value.reduce((sum, acc) => {
            const parsed = acc?.account?.data?.parsed as
              | ParsedTokenAccountInfo
              | undefined;
            const amt = parsed?.info?.tokenAmount?.uiAmount ?? 0;
            return sum + Number(amt || 0);
          }, 0);

          setUserShares(String(tokenUi));
        } catch (err) {
          console.error("Failed to fetch balances via RPC", err);
          if (!cancelled) {
            setUserShares(null);
            setUsdcBalance(null);
            setUsdcBalanceRaw(null);
          }
        }
      } catch {
        if (!cancelled) setUserShares(null);
      } finally {
        if (!cancelled) setSharesLoading(false);
      }
    };

    void fetchHoldings();

    return () => {
      cancelled = true;
    };
  }, [tokenAddress, userId, resolvedOwnerAddress, mint]);

  return {
    userShares,
    setUserShares,
    sharesLoading,
    usdcBalance,
    usdcBalanceRaw,
  };
}
