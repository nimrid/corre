import { useCallback, useMemo, useRef } from "react";
import {
  useQuery,
  useQueryClient,
  type QueryObserverResult,
} from "@tanstack/react-query";
import { formatEther } from "viem";
import { fetchSolanaUsdcBalance, invalidateSolanaBalanceCache, SOLANA_USDC_MINT } from "@/services/solanaRpc";
import { getArcPublicClient } from "@/config/arcChain";
import { apiFetch } from "@/services/apiClient";
import {
  computePortfolioSummary,
  dedupeWallets,
  parsePendingUsdcAmount,
  type NormalizedWallet,
  type RawWalletInput,
  type WalletNetwork,
} from "@/utils/portfolioMath";

export type WalletBalanceInput = Omit<RawWalletInput, "network"> & {
  network?: WalletNetwork;
};

export interface UsePortfolioBalancesParams {
  privyUserId?: string;
  solanaWallets?: WalletBalanceInput[];
  arcWallets?: WalletBalanceInput[];
  primarySolanaAddress?: string;
}

export type WalletWithBalance = NormalizedWallet & {
  balanceUsd: number;
};

interface PortfolioBalancesQueryData {
  wallets: WalletWithBalance[];
  solanaWallets: WalletWithBalance[];
  arcWallets: WalletWithBalance[];
  solanaCashUsd: number;
  arcCashUsd: number;
  cashUsd: number;
  standardSavingsUsd: number;
  shieldedSavingsUsd: number;
  pendingWithdrawalUsd: number;
  savingsUsd: number;
  hasBalanceError: boolean;
}

export interface PortfolioBalancesResult extends PortfolioBalancesQueryData {
  isLoading: boolean;
  isFetching: boolean;
  refetch: () => Promise<QueryObserverResult<PortfolioBalancesQueryData, Error>>;
}

interface PendingWithdrawalRecord {
  owner?: string;
  mintAddress?: string;
  nativeAmount?: string | number | null;
}

interface LuloAccountResponse {
  maxWithdrawable?: {
    regular?: Record<string, number | string | null | undefined>;
  };
  pusdUsdBalance?: number | string | null;
}

function sanitizeNumber(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) {
    return 0;
  }
  return num;
}

function sumPendingUsdcWithdrawals(
  records: PendingWithdrawalRecord[],
  expectedOwner?: string,
): number {
  return records.reduce((total, record) => {
    if (!record || record.mintAddress !== SOLANA_USDC_MINT) {
      return total;
    }
    if (expectedOwner && record.owner && record.owner !== expectedOwner) {
      return total;
    }
    return total + parsePendingUsdcAmount(record.nativeAmount);
  }, 0);
}

export function usePortfolioBalances({
  privyUserId,
  solanaWallets = [],
  arcWallets = [],
  primarySolanaAddress,
}: UsePortfolioBalancesParams): PortfolioBalancesResult {
  const normalizedSolanaInputs = useMemo<RawWalletInput[]>(
    () =>
      solanaWallets.map((w) => ({
        ...w,
        network: "solana",
      })),
    [solanaWallets],
  );

  const normalizedArcInputs = useMemo<RawWalletInput[]>(
    () =>
      arcWallets.map((w) => ({
        ...w,
        network: "arc",
      })),
    [arcWallets],
  );

  const dedupedSolana = useMemo(
    () => dedupeWallets(normalizedSolanaInputs),
    [normalizedSolanaInputs],
  );

  const dedupedArc = useMemo(
    () => dedupeWallets(normalizedArcInputs),
    [normalizedArcInputs],
  );

  const solanaAddressKey = useMemo(
    () =>
      dedupedSolana
        .map((w) => `${w.address}:${w.label}:${w.isLinked ? "1" : "0"}`)
        .join("|"),
    [dedupedSolana],
  );

  const arcAddressKey = useMemo(
    () =>
      dedupedArc
        .map(
          (w) =>
            `${w.address.toLowerCase()}:${w.label}:${w.isLinked ? "1" : "0"}`,
        )
        .join("|"),
    [dedupedArc],
  );

  const enabled = Boolean(
    privyUserId ||
      primarySolanaAddress ||
      dedupedSolana.length > 0 ||
      dedupedArc.length > 0,
  );

  const query = useQuery<PortfolioBalancesQueryData, Error>({
    queryKey: [
      "portfolioBalances",
      privyUserId ?? "",
      primarySolanaAddress ?? "",
      solanaAddressKey,
      arcAddressKey,
    ],
    enabled,
    staleTime: 15_000,
    queryFn: async ({ signal }): Promise<PortfolioBalancesQueryData> => {
      // 1. Solana USDC balances (per-wallet graceful degradation to 0)
      const solanaBalancesPromise = (async (): Promise<{
        wallets: WalletWithBalance[];
        hasError: boolean;
      }> => {
        if (dedupedSolana.length === 0) return { wallets: [], hasError: false };
        const settled = await Promise.allSettled(
          dedupedSolana.map((wallet) => fetchSolanaUsdcBalance(wallet.address)),
        );
        let hasError = false;
        const wallets = dedupedSolana.map((wallet, idx) => {
          const outcome = settled[idx];
          if (outcome.status === "rejected") {
            hasError = true;
            return { ...wallet, balanceUsd: 0 };
          }
          return { ...wallet, balanceUsd: sanitizeNumber(outcome.value) };
        });
        return { wallets, hasError };
      })();

      // 2. Arc native USDC balances (per-wallet graceful degradation to 0)
      const arcBalancesPromise = (async (): Promise<{
        wallets: WalletWithBalance[];
        hasError: boolean;
      }> => {
        if (dedupedArc.length === 0) return { wallets: [], hasError: false };
        let arcClient: ReturnType<typeof getArcPublicClient>;
        try {
          arcClient = getArcPublicClient();
        } catch {
          return {
            wallets: dedupedArc.map((wallet) => ({ ...wallet, balanceUsd: 0 })),
            hasError: true,
          };
        }

        const settled = await Promise.allSettled(
          dedupedArc.map(async (wallet) => {
            const raw = await arcClient.getBalance({
              address: wallet.address as `0x${string}`,
            });
            return Number(formatEther(raw));
          }),
        );
        let hasError = false;
        const wallets = dedupedArc.map((wallet, idx) => {
          const outcome = settled[idx];
          if (outcome.status === "rejected") {
            hasError = true;
            return { ...wallet, balanceUsd: 0 };
          }
          return { ...wallet, balanceUsd: sanitizeNumber(outcome.value) };
        });
        return { wallets, hasError };
      })();

      // 3. Lulo savings account balances (non-blocking)
      const luloAccountPromise = (async (): Promise<{
        standardSavingsUsd: number;
        shieldedSavingsUsd: number;
        hasError: boolean;
      }> => {
        if (!primarySolanaAddress) {
          return { standardSavingsUsd: 0, shieldedSavingsUsd: 0, hasError: false };
        }

        try {
          const params = new URLSearchParams({ owner: primarySolanaAddress });
          const res = await apiFetch(`/lulo/account?${params.toString()}`, {
            method: "GET",
            signal,
          });

          if (!res.ok) {
            return { standardSavingsUsd: 0, shieldedSavingsUsd: 0, hasError: true };
          }

          const data = (await res.json()) as LuloAccountResponse | null;
          const standardSavingsUsd = sanitizeNumber(
            data?.maxWithdrawable?.regular?.[SOLANA_USDC_MINT] ?? 0,
          );
          const shieldedSavingsUsd = sanitizeNumber(data?.pusdUsdBalance ?? 0);

          return { standardSavingsUsd, shieldedSavingsUsd, hasError: false };
        } catch {
          return { standardSavingsUsd: 0, shieldedSavingsUsd: 0, hasError: true };
        }
      })();

      // 4. Pending Lulo withdrawals (prefer live Lulo on-chain state so claimed DB rows never inflate totals; fall back to DB only if Lulo is unreachable)
      const pendingWithdrawalPromise = (async (): Promise<number> => {
        if (primarySolanaAddress) {
          try {
            const params = new URLSearchParams({ owner: primarySolanaAddress });
            const res = await apiFetch(
              `/lulo/pending-withdrawals?${params.toString()}`,
              {
                method: "GET",
                signal,
              },
            );

            if (res.ok) {
              const data = (await res.json()) as {
                pendingWithdrawals?: PendingWithdrawalRecord[];
              };
              const luloPending = Array.isArray(data?.pendingWithdrawals)
                ? data.pendingWithdrawals
                : [];
              return sumPendingUsdcWithdrawals(luloPending, primarySolanaAddress);
            }
          } catch {
            // Fall through to DB fallback if Lulo is unreachable
          }
        }

        if (privyUserId) {
          try {
            const res = await apiFetch(
              `/withdrawals/pending?privyUserId=${encodeURIComponent(privyUserId)}`,
              { signal },
            );
            if (res.ok) {
              const data = (await res.json()) as {
                pendingWithdrawals?: PendingWithdrawalRecord[];
              };
              const pendingList = Array.isArray(data?.pendingWithdrawals)
                ? data.pendingWithdrawals
                : [];
              return sumPendingUsdcWithdrawals(pendingList);
            }
          } catch {
            return 0;
          }
        }

        return 0;

        return 0;
      })();

      const [solanaResult, arcResult, luloAccount, pendingWithdrawalUsd] =
        await Promise.all([
          solanaBalancesPromise,
          arcBalancesPromise,
          luloAccountPromise,
          pendingWithdrawalPromise,
        ]);

      const solanaWithBalances = solanaResult.wallets;
      const arcWithBalances = arcResult.wallets;

      const solanaCashUsd = solanaWithBalances.reduce(
        (sum, wallet) => sum + wallet.balanceUsd,
        0,
      );
      const arcCashUsd = arcWithBalances.reduce(
        (sum, wallet) => sum + wallet.balanceUsd,
        0,
      );

      const summary = computePortfolioSummary({
        solanaCashUsd,
        arcCashUsd,
        standardSavingsUsd: luloAccount.standardSavingsUsd,
        shieldedSavingsUsd: luloAccount.shieldedSavingsUsd,
        pendingWithdrawalUsd,
      });

      const wallets = [...solanaWithBalances, ...arcWithBalances];

      return {
        wallets,
        solanaWallets: solanaWithBalances,
        arcWallets: arcWithBalances,
        solanaCashUsd: summary.solanaCashUsd,
        arcCashUsd: summary.arcCashUsd,
        cashUsd: summary.cashUsd,
        standardSavingsUsd: summary.standardSavingsUsd,
        shieldedSavingsUsd: summary.shieldedSavingsUsd,
        pendingWithdrawalUsd: summary.pendingWithdrawalUsd,
        savingsUsd: summary.savingsUsd,
        hasBalanceError:
          solanaResult.hasError || arcResult.hasError || luloAccount.hasError,
      };
    },
  });

  const fallbackSolanaWallets = useMemo<WalletWithBalance[]>(
    () => dedupedSolana.map((wallet) => ({ ...wallet, balanceUsd: 0 })),
    [dedupedSolana],
  );

  const fallbackArcWallets = useMemo<WalletWithBalance[]>(
    () => dedupedArc.map((wallet) => ({ ...wallet, balanceUsd: 0 })),
    [dedupedArc],
  );

  const fallbackWallets = useMemo<WalletWithBalance[]>(
    () => [...fallbackSolanaWallets, ...fallbackArcWallets],
    [fallbackSolanaWallets, fallbackArcWallets],
  );

  const dedupedSolanaRef = useRef(dedupedSolana);
  dedupedSolanaRef.current = dedupedSolana;

  const { refetch: refetchQuery } = query;

  const refetch = useCallback(() => {
    for (const wallet of dedupedSolanaRef.current) {
      invalidateSolanaBalanceCache(wallet.address);
    }
    return refetchQuery();
  }, [refetchQuery]);

  const data = query.data;

  return {
    wallets: data?.wallets ?? fallbackWallets,
    solanaWallets: data?.solanaWallets ?? fallbackSolanaWallets,
    arcWallets: data?.arcWallets ?? fallbackArcWallets,
    solanaCashUsd: data?.solanaCashUsd ?? 0,
    arcCashUsd: data?.arcCashUsd ?? 0,
    cashUsd: data?.cashUsd ?? 0,
    standardSavingsUsd: data?.standardSavingsUsd ?? 0,
    shieldedSavingsUsd: data?.shieldedSavingsUsd ?? 0,
    pendingWithdrawalUsd: data?.pendingWithdrawalUsd ?? 0,
    savingsUsd: data?.savingsUsd ?? 0,
    hasBalanceError: data?.hasBalanceError ?? false,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    refetch,
  };
}

export function useInvalidatePortfolioBalances() {
  const queryClient = useQueryClient();
  return useCallback(() => {
    invalidateSolanaBalanceCache();
    return queryClient.invalidateQueries({ queryKey: ["portfolioBalances"] });
  }, [queryClient]);
}
