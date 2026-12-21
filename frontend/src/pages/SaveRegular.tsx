import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { usePrivy } from "@privy-io/react-auth";
import {
  useSignAndSendTransaction,
  useWallets as useSolanaWallets,
} from "@privy-io/react-auth/solana";
import { AppShell } from "@/components/layout/AppShell";
import { PendingWithdrawalCard } from "@/components/savings/PendingWithdrawalCard";
import { VaultActionCard } from "@/components/savings/VaultActionCard";
import { VaultDetailsCard } from "@/components/savings/VaultDetailsCard";
import { VaultHeader } from "@/components/savings/VaultHeader";
import { VaultPositionCard } from "@/components/savings/VaultPositionCard";
import { useInvalidatePortfolioBalances } from "@/hooks/usePortfolioBalances";
import { apiFetch } from "@/services/apiClient";
import {
  getErrorMessage,
  signAndSendLuloTransaction,
} from "@/services/solanaSponsorship";
import {
  type PendingWithdrawalItem,
  type VaultActionMode,
  computePendingWithdrawalTiming,
  fetchVaultApy,
  mergePendingWithdrawals,
  parseVaultActionParam,
} from "@/utils/savingsHelpers";

const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const LULO_REFERRER = (
  import.meta.env.VITE_LULO_REFERRER ||
  "597T8XMSLJkt39cmTivoQdEBKyufXGipC2nKeJSzPmHe"
).trim();

interface LuloAccountResponse {
  maxWithdrawable?: {
    regular?: Record<string, number>;
  };
  regularInterestEarned?: number;
}

interface DbPendingWithdrawalsResponse {
  pendingWithdrawals?: PendingWithdrawalItem[];
}

interface LuloPendingWithdrawalRaw {
  owner?: string;
  mintAddress?: string;
  withdrawalId?: number | string;
  nativeAmount?: string | number;
  createdTimestamp?: number | string;
  cooldownSeconds?: number | string;
}

interface LuloPendingWithdrawalsResponse {
  pendingWithdrawals?: LuloPendingWithdrawalRaw[];
}

const SaveRegular = () => {
  const location = useLocation();
  const { user } = usePrivy();
  const { signAndSendTransaction } = useSignAndSendTransaction();
  const { wallets } = useSolanaWallets();
  const walletAddress = wallets[0]?.address;
  const invalidatePortfolioBalances = useInvalidatePortfolioBalances();

  const [mode, setMode] = useState<VaultActionMode>(() => {
    const searchString =
      location.search ||
      (typeof window !== "undefined" ? window.location.search : "") ||
      "";
    return parseVaultActionParam(searchString).mode;
  });
  const [amount, setAmount] = useState(() => {
    const searchString =
      location.search ||
      (typeof window !== "undefined" ? window.location.search : "") ||
      "";
    return parseVaultActionParam(searchString).amount ?? "";
  });

  // Pre-fill mode and amount when coming from ChatGPT / Claude MCP link
  useEffect(() => {
    const searchString =
      location.search ||
      (typeof window !== "undefined" ? window.location.search : "") ||
      "";
    const parsed = parseVaultActionParam(searchString);
    if (new URLSearchParams(searchString).has("action")) {
      setMode(parsed.mode);
    }
    if (parsed.amount !== null) {
      setAmount(parsed.amount);
    }
  }, [location.search]);

  const [apy, setApy] = useState<number | null>(null);
  const [apyLoading, setApyLoading] = useState(true);

  const [pendingAction, setPendingAction] = useState<
    "deposit" | "withdraw" | "complete" | null
  >(null);
  const [claimingWithdrawalId, setClaimingWithdrawalId] = useState<
    number | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [successState, setSuccessState] = useState<{
    message: string;
    signature?: string;
  } | null>(null);

  const [positionLoading, setPositionLoading] = useState(false);
  const [positionError, setPositionError] = useState<string | null>(null);
  const [regularDeposited, setRegularDeposited] = useState<number | null>(null);
  const [regularInterestEarned, setRegularInterestEarned] = useState<
    number | null
  >(null);
  const [usdcWalletBalance, setUsdcWalletBalance] = useState<number | null>(
    null,
  );

  const [pendingLoading, setPendingLoading] = useState(false);
  const [pendingError, setPendingError] = useState<string | null>(null);
  const [pendingWithdrawals, setPendingWithdrawals] = useState<
    PendingWithdrawalItem[]
  >([]);
  const [refreshing, setRefreshing] = useState(false);
  const recentlyClaimedIdsRef = useRef<Set<number>>(new Set());
  const pendingActionRef = useRef<"deposit" | "withdraw" | "complete" | null>(null);

  useEffect(() => {
    let cancelled = false;
    setApyLoading(true);
    void fetchVaultApy("regular")
      .then((value) => {
        if (!cancelled) {
          setApy(value);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setApyLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const fetchPosition = useCallback(
    async (options?: { silent?: boolean; forceRefresh?: boolean }) => {
      if (!walletAddress) return;

      try {
        if (!options?.silent) {
          setPositionLoading(true);
        }
        setPositionError(null);

        const params = new URLSearchParams({ owner: walletAddress });
        const res = await apiFetch(`/lulo/account?${params.toString()}`, {
          method: "GET",
        });

        if (!res.ok) {
          throw new Error(`Failed to fetch account: ${res.status}`);
        }

        const data = (await res.json()) as LuloAccountResponse;

        const maxWithdrawable = data?.maxWithdrawable ?? {};
        const regularMap = maxWithdrawable?.regular ?? {};
        const regularForUsdc =
          typeof regularMap[USDC_MINT] === "number" ? regularMap[USDC_MINT] : 0;

        setRegularDeposited(regularForUsdc);
        setRegularInterestEarned(
          typeof data?.regularInterestEarned === "number"
            ? data.regularInterestEarned
            : 0,
        );
      } catch (err: unknown) {
        setPositionError(getErrorMessage(err) || "Failed to load position");
      } finally {
        if (!options?.silent) {
          setPositionLoading(false);
        }
      }

      // Fetch wallet USDC balance via shared cached RPC helper
      try {
        const { fetchSolanaUsdcBalance } = await import(
          "@/services/solanaRpc"
        );
        const uiBalance = await fetchSolanaUsdcBalance(
          walletAddress,
          Boolean(options?.forceRefresh),
        );
        setUsdcWalletBalance(uiBalance);
      } catch {
        // Non-blocking; balance check will be skipped if fetch fails.
      }
    },
    [walletAddress],
  );

  const fetchPending = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!user?.id) return;

      try {
        if (!options?.silent) {
          setPendingLoading(true);
        }
        setPendingError(null);

        const res = await apiFetch(
          `/withdrawals/pending?privyUserId=${encodeURIComponent(user.id)}`,
        );

        let dbUsdcItems: PendingWithdrawalItem[] = [];
        if (res.ok) {
          const data = (await res.json()) as DbPendingWithdrawalsResponse;
          const list: PendingWithdrawalItem[] =
            data?.pendingWithdrawals ?? [];
          dbUsdcItems = list.filter(
            (w) =>
              w &&
              w.mintAddress === USDC_MINT &&
              !recentlyClaimedIdsRef.current.has(Number(w.withdrawalId)),
          );
        }

        // Sync from Lulo for any USDC pending withdrawals missing from DB
        const luloUsdcItems: PendingWithdrawalItem[] = [];

        if (walletAddress) {
          const listParams = new URLSearchParams({
            owner: walletAddress,
          });
          const listRes = await apiFetch(
            `/lulo/pending-withdrawals?${listParams.toString()}`,
            {
              method: "GET",
            },
          );

          if (listRes.ok) {
            const listData =
              (await listRes.json()) as LuloPendingWithdrawalsResponse;
            const pendingList = listData?.pendingWithdrawals ?? [];
            const matchingList = pendingList.filter(
              (w) =>
                w &&
                w.owner === walletAddress &&
                w.mintAddress === USDC_MINT,
            );

            const returnedLuloIds = new Set(
              matchingList.map((w) => Number(w.withdrawalId)),
            );
            for (const claimedId of recentlyClaimedIdsRef.current) {
              if (!returnedLuloIds.has(claimedId)) {
                recentlyClaimedIdsRef.current.delete(claimedId);
              }
            }

            const knownDbIds = new Set(
              dbUsdcItems.map((item) => item.withdrawalId),
            );
            const syncPromises: Promise<unknown>[] = [];

            for (const matching of matchingList) {
              const withdrawalId = Number(matching.withdrawalId);
              if (recentlyClaimedIdsRef.current.has(withdrawalId)) {
                continue;
              }
              const createdSec = Number(matching.createdTimestamp ?? 0);
              const cooldownSec = Number(matching.cooldownSeconds ?? 0);
              const timing = computePendingWithdrawalTiming({
                createdTimestampSec: createdSec,
                cooldownSeconds: cooldownSec,
              });

              luloUsdcItems.push({
                withdrawalId,
                mintAddress: matching.mintAddress ?? USDC_MINT,
                nativeAmount: String(matching.nativeAmount ?? "0"),
                createdTimestamp: createdSec,
                cooldownSeconds: cooldownSec,
                readyAt: timing.readyAtIso,
                canComplete: timing.canComplete,
              });

              if (!knownDbIds.has(withdrawalId)) {
                syncPromises.push(
                  apiFetch("/withdrawals/pending", {
                    method: "POST",
                    headers: {
                      "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                      privyUserId: user.id,
                      owner: walletAddress,
                      withdrawalId: matching.withdrawalId,
                      mintAddress: matching.mintAddress,
                      nativeAmount: matching.nativeAmount,
                      createdTimestamp: matching.createdTimestamp,
                      cooldownSeconds: cooldownSec,
                      source: "save_regular_withdraw_sync",
                    }),
                  }).catch((err) => {
                    console.error("[SaveRegular] Failed to sync pending withdrawal:", err);
                  }),
                );
              }
            }

            if (syncPromises.length > 0) {
              await Promise.all(syncPromises);
            }
          }
        }

        setPendingWithdrawals(
          mergePendingWithdrawals(dbUsdcItems, luloUsdcItems),
        );
      } catch (err: unknown) {
        setPendingError(
          getErrorMessage(err) || "Failed to load pending withdrawals",
        );
      } finally {
        if (!options?.silent) {
          setPendingLoading(false);
        }
      }
    },
    [user?.id, walletAddress],
  );

  useEffect(() => {
    void fetchPosition();
  }, [fetchPosition]);

  useEffect(() => {
    void fetchPending();
  }, [fetchPending]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        fetchPosition({ silent: true, forceRefresh: true }),
        fetchPending({ silent: true }),
      ]);
    } finally {
      setRefreshing(false);
    }
  }, [fetchPosition, fetchPending]);

  const handleModeChange = useCallback((nextMode: VaultActionMode) => {
    setMode(nextMode);
    setError(null);
    setSuccessState(null);
  }, []);

  const handleDeposit = async (e: FormEvent) => {
    e.preventDefault();
    if (pendingAction !== null || pendingActionRef.current !== null) return;
    setError(null);
    setSuccessState(null);

    const parsedAmount = Number(amount);
    if (!amount || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError("Please enter a valid amount.");
      return;
    }

    if (parsedAmount < 1) {
      setError("Minimum deposit is $1. Please enter an amount of at least $1.");
      return;
    }

    const selectedWallet = wallets[0];
    if (!selectedWallet?.address) {
      setError(
        "No Solana wallet found. Please make sure your wallet is connected.",
      );
      return;
    }

    if (usdcWalletBalance !== null && parsedAmount > usdcWalletBalance) {
      setError(
        `Insufficient USDC balance. You have ${usdcWalletBalance.toLocaleString(undefined, { maximumFractionDigits: 2 })} USDC available.`,
      );
      return;
    }

    try {
      pendingActionRef.current = "deposit";
      setPendingAction("deposit");

      const owner = selectedWallet.address;
      const depositAmountStr = amount;
      const regularAmount = Number(depositAmountStr); // pass raw USDC amount, no 6-decimal conversion

      const txResult = await signAndSendLuloTransaction({
        wallet: selectedWallet,
        signAndSendTransaction,
        privyUserId: user?.id,
        amountUSD: regularAmount,
        generatePath: "/lulo/generate/deposit",
        buildPayload: (feePayer) => ({
          owner,
          feePayer,
          mintAddress: USDC_MINT,
          regularAmount,
          protectedAmount: 0,
          referrer: LULO_REFERRER,
        }),
        generateErrorLabel: "deposit transaction",
        missingTxErrorMessage: "Deposit transaction not found in Lulo response.",
      });

      if (txResult.blocked) {
        setError(txResult.reason);
        return;
      }

      const signature = txResult.signature;

      setAmount("");
      setSuccessState({
        message: "Deposit submitted.",
        signature: signature || undefined,
      });
      void fetchPosition({ silent: true, forceRefresh: true });
      void invalidatePortfolioBalances();

      const privyUserId = user?.id;
      if (privyUserId && signature) {
        void apiFetch("/transactions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            privyUserId,
            chainType: "solana",
            assetSymbol: "USDC",
            amount: depositAmountStr,
            direction: "outgoing",
            txSignature: signature,
            fromAddress: owner,
            toAddress: "lulo_vault_regular",
            source: "save_regular_deposit",
          }),
        }).catch((err) => {
          console.error("[SaveRegular] Failed to record deposit transaction:", err);
        });

        void apiFetch("/savings-activity", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            privyUserId,
            vaultType: "regular",
            direction: "deposit",
            usdcAmount: depositAmountStr,
            walletAddress: owner,
            txSignature: signature,
            source: "save_regular_deposit",
          }),
        }).catch((err) => {
          console.error("[SaveRegular] Failed to record deposit savings activity:", err);
        });
      }
    } catch (err: unknown) {
      const msg = getErrorMessage(err);
      const isCancelled = /reject|cancel|denied|refused|connect to wallet/i.test(
        msg,
      );
      setError(
        isCancelled
          ? "Cancelled transaction."
          : msg || "Failed to deposit into vault.",
      );
    } finally {
      pendingActionRef.current = null;
      setPendingAction(null);
    }
  };

  const handleCompleteWithdraw = async (withdrawal: PendingWithdrawalItem) => {
    if (pendingAction !== null || pendingActionRef.current !== null) return;
    setError(null);
    setSuccessState(null);

    const selectedWallet = wallets[0];
    if (!selectedWallet?.address) {
      setError(
        "No Solana wallet found. Please make sure your wallet is connected.",
      );
      return;
    }

    const liveTiming = computePendingWithdrawalTiming({
      createdTimestampSec: withdrawal.createdTimestamp,
      cooldownSeconds: withdrawal.cooldownSeconds,
      readyAtIso: withdrawal.readyAt,
    });

    if (!withdrawal.canComplete && !liveTiming.canComplete) {
      setError("Withdrawal is still in cooldown. Please try again later.");
      return;
    }

    const privyUserId = user?.id;
    if (!privyUserId) {
      setError("User not found when completing withdrawal.");
      return;
    }

    try {
      pendingActionRef.current = "complete";
      setPendingAction("complete");
      setClaimingWithdrawalId(withdrawal.withdrawalId);

      const owner = selectedWallet.address;
      const actualAmount = withdrawal.nativeAmount
        ? Number(withdrawal.nativeAmount) / Math.pow(10, 6)
        : 0;

      const txResult = await signAndSendLuloTransaction({
        wallet: selectedWallet,
        signAndSendTransaction,
        privyUserId: user?.id,
        amountUSD: actualAmount,
        generatePath: "/lulo/generate/completeRegularWithdrawal",
        buildPayload: (feePayer) => ({
          owner,
          feePayer,
          pendingWithdrawalId: withdrawal.withdrawalId,
        }),
        generateErrorLabel: "complete withdraw transaction",
        missingTxErrorMessage:
          "Complete withdraw transaction not found in Lulo response.",
      });

      if (txResult.blocked) {
        setError(txResult.reason);
        return;
      }

      const signature = txResult.signature;

      recentlyClaimedIdsRef.current.add(withdrawal.withdrawalId);

      setSuccessState({
        message: "Withdrawal claimed to your wallet.",
        signature: signature || undefined,
      });

      await apiFetch("/withdrawals/complete", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          privyUserId,
          withdrawalId: withdrawal.withdrawalId,
        }),
      }).catch((err) => {
        console.error("[SaveRegular] Failed to mark withdrawal complete:", err);
      });

      const actualAmountStr = withdrawal.nativeAmount
        ? (Number(withdrawal.nativeAmount) / Math.pow(10, 6)).toString()
        : "0";

      await apiFetch("/transactions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          privyUserId,
          chainType: "solana",
          assetSymbol: "USDC",
          amount: actualAmountStr,
          direction: "incoming",
          txSignature: signature,
          fromAddress: "lulo_vault_regular",
          toAddress: owner,
          source: "save_regular_withdraw",
        }),
      }).catch((err) => {
        console.error("[SaveRegular] Failed to record withdrawal transaction:", err);
      });

      void apiFetch("/savings-activity", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          privyUserId,
          vaultType: "regular",
          direction: "withdrawal",
          usdcAmount: actualAmountStr,
          walletAddress: owner,
          txSignature: signature,
          source: "save_regular_withdraw",
        }),
      }).catch((err) => {
        console.error("[SaveRegular] Failed to record withdrawal savings activity:", err);
      });

      setPendingWithdrawals((prev) =>
        prev.filter((item) => item.withdrawalId !== withdrawal.withdrawalId),
      );
      void fetchPosition({ silent: true, forceRefresh: true });
      void fetchPending({ silent: true });
      void invalidatePortfolioBalances();
    } catch (err: unknown) {
      const msg = getErrorMessage(err);
      const isCancelled = /reject|cancel|denied|refused|connect to wallet/i.test(
        msg,
      );
      setError(
        isCancelled
          ? "Cancelled transaction."
          : msg || "Failed to complete withdrawal.",
      );
    } finally {
      pendingActionRef.current = null;
      setPendingAction(null);
      setClaimingWithdrawalId(null);
    }
  };

  const handleWithdraw = async () => {
    if (pendingAction !== null || pendingActionRef.current !== null) return;
    setError(null);
    setSuccessState(null);

    const parsedAmount = Number(amount);
    if (!amount || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError("Please enter a valid amount.");
      return;
    }

    if (parsedAmount < 1) {
      setError(
        "Minimum withdrawal is $1. Please enter an amount of at least $1.",
      );
      return;
    }

    if (regularDeposited === null || regularDeposited === 0) {
      setError("You have no standard balance to withdraw.");
      return;
    }

    if (parsedAmount > regularDeposited) {
      setError(
        `Insufficient standard balance. You have ${regularDeposited.toLocaleString(undefined, { maximumFractionDigits: 2 })} USDC available.`,
      );
      return;
    }

    const selectedWallet = wallets[0];
    if (!selectedWallet?.address) {
      setError(
        "No Solana wallet found. Please make sure your wallet is connected.",
      );
      return;
    }

    const knownWithdrawalIds = new Set(
      pendingWithdrawals.map((item) => item.withdrawalId),
    );

    try {
      pendingActionRef.current = "withdraw";
      setPendingAction("withdraw");

      const owner = selectedWallet.address;
      const withdrawAmount = parsedAmount; // raw USDC amount, no 6-decimal conversion

      // Phase 1: initiate regular withdraw
      const txResult = await signAndSendLuloTransaction({
        wallet: selectedWallet,
        signAndSendTransaction,
        privyUserId: user?.id,
        amountUSD: withdrawAmount,
        generatePath: "/lulo/generate/initiateRegularWithdraw",
        buildPayload: (feePayer) => ({
          owner,
          feePayer,
          mintAddress: USDC_MINT,
          amount: withdrawAmount,
        }),
        generateErrorLabel: "initiate withdraw transaction",
        missingTxErrorMessage:
          "Initiate withdraw transaction not found in Lulo response.",
      });

      if (txResult.blocked) {
        setError(txResult.reason);
        return;
      }

      const signature = txResult.signature;

      const showConfirmationPendingSuccess = () => {
        setAmount("");
        setSuccessState({
          message:
            "Withdrawal submitted — it will appear in Pending Withdrawals once confirmed on-chain.",
          signature: signature || undefined,
        });
        void fetchPosition({ silent: true, forceRefresh: true });
        void fetchPending({ silent: true });
        void invalidatePortfolioBalances();
      };

      // Look up the pending withdrawal id via listPendingWithdrawals on Lulo,
      // then persist it in our backend so cooldown state is shared across devices.
      // Any lookup/persistence error after broadcast must still show confirmation-pending success.
      try {
        const listParams = new URLSearchParams({ owner });
        const listRes = await apiFetch(
          `/lulo/pending-withdrawals?${listParams.toString()}`,
          {
            method: "GET",
          },
        );

        if (!listRes.ok) {
          showConfirmationPendingSuccess();
          return;
        }

        const listData =
          (await listRes.json()) as LuloPendingWithdrawalsResponse;
        const pendingList: LuloPendingWithdrawalRaw[] = Array.isArray(
          listData?.pendingWithdrawals,
        )
          ? listData.pendingWithdrawals
          : [];

        const matchingCandidates = pendingList
          .filter(
            (w) =>
              w &&
              w.owner === owner &&
              w.mintAddress === USDC_MINT &&
              !recentlyClaimedIdsRef.current.has(Number(w.withdrawalId)),
          )
          .sort(
            (a, b) =>
              Number(b.createdTimestamp ?? 0) - Number(a.createdTimestamp ?? 0),
          );

        const matching =
          matchingCandidates.find(
            (w) => !knownWithdrawalIds.has(Number(w.withdrawalId)),
          ) ??
          (knownWithdrawalIds.size === 0 ? matchingCandidates[0] : undefined);

        if (!matching) {
          showConfirmationPendingSuccess();
          return;
        }

        const privyUserId = user?.id;
        if (!privyUserId) {
          showConfirmationPendingSuccess();
          return;
        }

        const createdSec = Number(matching.createdTimestamp ?? 0);
        const cooldownSec = Number(matching.cooldownSeconds ?? 0);

        await apiFetch("/withdrawals/pending", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            privyUserId,
            owner,
            withdrawalId: matching.withdrawalId,
            mintAddress: matching.mintAddress,
            nativeAmount: matching.nativeAmount,
            createdTimestamp: matching.createdTimestamp,
            cooldownSeconds: cooldownSec,
            source: "save_regular_withdraw",
          }),
        }).catch((err) => {
          console.error("[SaveRegular] Failed to persist pending withdrawal:", err);
        });

        const timing = computePendingWithdrawalTiming({
          createdTimestampSec: createdSec,
          cooldownSeconds: cooldownSec,
        });

        const newPendingItem: PendingWithdrawalItem = {
          withdrawalId: Number(matching.withdrawalId),
          mintAddress: matching.mintAddress ?? USDC_MINT,
          nativeAmount: String(matching.nativeAmount ?? "0"),
          createdTimestamp: createdSec,
          cooldownSeconds: cooldownSec,
          readyAt: timing.readyAtIso,
          canComplete: timing.canComplete,
        };

        setAmount("");
        setSuccessState({
          message:
            "Withdrawal initiated. You will be able to complete it after the cooldown period.",
          signature: signature || undefined,
        });

        // Refresh pending state so the UI shows the scheduled withdrawal.
        setPendingWithdrawals((prev) =>
          mergePendingWithdrawals(prev, [newPendingItem]),
        );
        void fetchPosition({ silent: true, forceRefresh: true });
        void fetchPending({ silent: true });
        void invalidatePortfolioBalances();
      } catch {
        showConfirmationPendingSuccess();
      }
    } catch (err: unknown) {
      const msg = getErrorMessage(err);
      const isCancelled = /reject|cancel|denied|refused|connect to wallet/i.test(
        msg,
      );
      setError(
        isCancelled
          ? "Cancelled transaction."
          : msg || "Failed to withdraw from vault.",
      );
    } finally {
      pendingActionRef.current = null;
      setPendingAction(null);
    }
  };

  const actionCard = (
    <VaultActionCard
      vaultType="regular"
      mode={mode}
      onModeChange={handleModeChange}
      amount={amount}
      onAmountChange={setAmount}
      walletBalance={usdcWalletBalance}
      vaultBalance={regularDeposited}
      apy={apy}
      pendingAction={pendingAction}
      error={error}
      success={successState}
      onDeposit={handleDeposit}
      onWithdraw={handleWithdraw}
    />
  );

  return (
    <AppShell subtitle="Standard savings" maxWidth="default">
      <div className="space-y-6">
        <VaultHeader vaultType="regular" apy={apy} apyLoading={apyLoading} />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-6">
            <VaultPositionCard
              vaultType="regular"
              balance={regularDeposited}
              interestEarned={regularInterestEarned}
              loading={positionLoading}
              error={positionError}
              refreshing={refreshing}
              onRefresh={handleRefresh}
            />

            <div className="lg:hidden">{actionCard}</div>

            <PendingWithdrawalCard
              withdrawals={pendingWithdrawals}
              loading={pendingLoading}
              error={pendingError}
              pendingAction={pendingAction}
              claimingWithdrawalId={claimingWithdrawalId}
              onClaim={handleCompleteWithdraw}
            />

            <VaultDetailsCard vaultType="regular" apy={apy} />
          </div>

          <aside className="hidden lg:block lg:col-span-4 lg:sticky lg:top-20">
            {actionCard}
          </aside>
        </div>
      </div>
    </AppShell>
  );
};

export default SaveRegular;
