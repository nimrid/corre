import { useState, useEffect, useMemo, useRef } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { dedupeWallets, type RawWalletInput } from "@/utils/portfolioMath";

export const Balance = ({ wallet, address, chain }: { wallet: any; address?: string; chain?: "solana" | "arc" }) => {
  const { user } = usePrivy();
  const [balance, setBalance] = useState<string>("-");

  const walletChain = wallet?.chainType || wallet?.walletClientType || wallet?.chain;

  useEffect(() => {
    let isMounted = true;

    const fetchBalance = async () => {
      try {
        // For Arc wallets, fetch native USDC balance directly via Arc RPC.
        if (chain === "arc" || walletChain === "arc") {
          if (!address) {
            if (isMounted) setBalance("-");
            return;
          }

          try {
            const { formatEther } = await import("viem");
            const { getArcPublicClient } = await import("@/config/arcChain");
            const client = getArcPublicClient();
            const raw = await client.getBalance({
              address: address as `0x${string}`,
            });
            const formatted = formatEther(raw);
            if (isMounted) {
              setBalance(
                `${Number(formatted).toLocaleString(undefined, {
                  maximumFractionDigits: 4,
                })} USDC`
              );
            }
            return;
          } catch {
            if (isMounted) setBalance("0 USDC");
            return;
          }
        }

        // For Solana wallets, fetch USDC SPL token balance directly via RPC.
        if (
          chain === "solana" ||
          walletChain === "solana"
        ) {
          if (!address) {
            if (isMounted) setBalance("-");
            return;
          }

          const { fetchSolanaUsdcBalance } = await import("@/services/solanaRpc");
          const ui = await fetchSolanaUsdcBalance(address);
          if (isMounted) {
            setBalance(
              `${Number(ui).toLocaleString(undefined, {
                maximumFractionDigits: 4,
              })} USDC`,
            );
          }
          return;
        }

        // For non-Solana wallets, use Privy's wallet balance API via wallet_id.
        if (!user) {
          if (isMounted) setBalance("-");
          return;
        }

        const linkedWallets = (user.linkedAccounts ?? []).filter(
          (a: any) => a.type === "wallet" || a.type === "smart_wallet",
        );

        const matching = linkedWallets.find((a: any) => {
          const accountAddress = (a.address ?? a.walletAddress) as string | undefined;
          return (
            accountAddress &&
            accountAddress.toLowerCase() === (address ?? "").toLowerCase()
          );
        });

        const walletId = (matching as any)?.walletId ?? (matching as any)?.wallet_id;

        if (!walletId) {
          if (isMounted) setBalance("-");
          return;
        }

        const res = await fetch(
          `https://api.privy.io/v1/wallets/${walletId}/balance`,
          {
            method: "GET",
            headers: {
              "Content-Type": "application/json",
            },
          },
        );

        if (!res.ok) {
          if (isMounted) setBalance("-");
          return;
        }

        const data: any = await res.json();

        if (!Array.isArray(data.balances) || !data.balances.length) {
          if (isMounted) setBalance("0");
          return;
        }

        const primary = data.balances[0];
        const symbol = primary.asset?.toUpperCase?.() ?? primary.asset ?? "";
        const raw = primary.raw_value ?? "0";
        const decimals =
          typeof primary.decimals === "number" ? primary.decimals : 18;

        const asNumber = Number(raw) / 10 ** decimals;
        if (isMounted) {
          setBalance(
            `${asNumber.toLocaleString(undefined, {
              maximumFractionDigits: 4,
            })} ${symbol}`,
          );
        }
      } catch {
        if (isMounted) setBalance("-");
      }
    };

    fetchBalance();

    return () => {
      isMounted = false;
    };
  }, [user?.id, address, walletChain, chain]);

  return (
    <p className="font-mono tabular-nums text-base font-semibold text-foreground">
      {balance}
    </p>
  );
};

export const TotalBalance = ({ wallets }: { wallets: any[] }) => {
  const [total, setTotal] = useState<string>("-");

  const normalizedWallets = useMemo(() => {
    const rawInputs: RawWalletInput[] = wallets
      .map((wallet): RawWalletInput | null => {
        const address = wallet?.address as string | undefined;
        if (!address || typeof address !== "string") return null;

        const isArc =
          wallet?.chain === "arc" ||
          wallet?.chainType === "ethereum" ||
          wallet?.chain_type === "ethereum" ||
          wallet?.chain === "ethereum" ||
          wallet?.walletClientType === "ethereum" ||
          address.startsWith("0x");

        return {
          address,
          network: isArc ? "arc" : "solana",
        };
      })
      .filter((item): item is RawWalletInput => item !== null);

    return dedupeWallets(rawInputs);
  }, [wallets]);

  const normalizedWalletsRef = useRef(normalizedWallets);
  normalizedWalletsRef.current = normalizedWallets;

  // Create a stable key from deduplicated wallets to avoid re-fetching on reference changes
  const walletsKey = useMemo(() => {
    return normalizedWallets
      .map((w) => `${w.network}:${w.network === "arc" ? w.address.toLowerCase() : w.address}`)
      .join("|");
  }, [normalizedWallets]);

  useEffect(() => {
    let isMounted = true;
    const currentWallets = normalizedWalletsRef.current;

    const fetchTotal = async () => {
      try {
        if (!currentWallets.length) {
          if (isMounted) setTotal("-");
          return;
        }

        const solanaWallets = currentWallets.filter((w) => w.network === "solana");
        const arcWallets = currentWallets.filter((w) => w.network === "arc");

        const solanaPromise = (async () => {
          if (!solanaWallets.length) return 0;
          const { fetchSolanaUsdcBalance } = await import("@/services/solanaRpc");
          const settled = await Promise.allSettled(
            solanaWallets.map((w) => fetchSolanaUsdcBalance(w.address)),
          );
          return settled.reduce((acc, outcome) => {
            if (outcome.status !== "fulfilled") return acc;
            const val = Number(outcome.value);
            return acc + (Number.isFinite(val) && val > 0 ? val : 0);
          }, 0);
        })();

        const arcPromise = (async () => {
          if (!arcWallets.length) return 0;
          try {
            const [{ formatEther }, { getArcPublicClient }] = await Promise.all([
              import("viem"),
              import("@/config/arcChain"),
            ]);
            const client = getArcPublicClient();
            const settled = await Promise.allSettled(
              arcWallets.map(async (w) => {
                const raw = await client.getBalance({
                  address: w.address as `0x${string}`,
                });
                return Number(formatEther(raw));
              }),
            );
            return settled.reduce((acc, outcome) => {
              if (outcome.status !== "fulfilled") return acc;
              const val = Number(outcome.value);
              return acc + (Number.isFinite(val) && val > 0 ? val : 0);
            }, 0);
          } catch {
            return 0;
          }
        })();

        const [solanaSum, arcSum] = await Promise.all([solanaPromise, arcPromise]);
        const sum = solanaSum + arcSum;

        if (isMounted) {
          setTotal(
            `${sum.toLocaleString("en-US", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })} USDC`,
          );
        }
      } catch {
        if (isMounted) setTotal("-");
      }
    };

    void fetchTotal();

    return () => {
      isMounted = false;
    };
  }, [walletsKey]);

  return (
    <div className="flex items-center gap-3">
      <p className="font-mono tabular-nums text-3xl sm:text-4xl font-semibold tracking-tight text-foreground">
        {total}
      </p>
    </div>
  );
};
