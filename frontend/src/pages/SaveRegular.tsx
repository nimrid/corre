import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { usePrivy } from "@privy-io/react-auth";
import {
  useSignAndSendTransaction,
  useWallets as useSolanaWallets,
} from "@privy-io/react-auth/solana";
import { Buffer } from "buffer";
import { AppShell } from "@/components/layout/AppShell";
import { PendingWithdrawalCard } from "@/components/savings/PendingWithdrawalCard";
import { VaultActionCard } from "@/components/savings/VaultActionCard";
import { VaultDetailsCard } from "@/components/savings/VaultDetailsCard";
import { VaultHeader } from "@/components/savings/VaultHeader";
import { VaultPositionCard } from "@/components/savings/VaultPositionCard";
import { useInvalidatePortfolioBalances } from "@/hooks/usePortfolioBalances";
import { apiFetch } from "@/services/apiClient";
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
const savings_base_url = "https://api.lulo.fi";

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

      const apiKey = import.meta.env.VITE_LULO_API_KEY;
      if (!apiKey) {
        setPositionError("Lulo API key is not configured (VITE_LULO_API_KEY)");
        return;
      }

      try {
        if (!options?.silent) {
          setPositionLoading(true);
        }
        setPositionError(null);

        const params = new URLSearchParams({ owner: walletAddress });
        const res = await fetch(
          `${savings_base_url}/v1/account.getAccount?${params.toString()}`,
          {
            method: "GET",
            headers: {
              "x-api-key": apiKey,
              "Content-Type": "application/json",
            },
          },
        );

        if (!res.ok) {
          throw new Error(`Failed to fetch account: ${res.status}`);
        }

        const data = await res.json();

        const maxWithdrawable = (data as any)?.maxWithdrawable ?? {};
        const regularMap = maxWithdrawable?.regular ?? {};
        const regularForUsdc =
          typeof regularMap[USDC_MINT] === "number" ? regularMap[USDC_MINT] : 0;

        setRegularDeposited(regularForUsdc);
        setRegularInterestEarned(
          typeof (data as any)?.regularInterestEarned === "number"
            ? (data as any).regularInterestEarned
            : 0,
        );
      } catch (err: any) {
        setPositionError(err?.message ?? "Failed to load position");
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
          const data = await res.json();
          const list: PendingWithdrawalItem[] =
            (data?.pendingWithdrawals ?? []) as PendingWithdrawalItem[];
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
          const apiKey = import.meta.env.VITE_LULO_API_KEY;
          if (apiKey) {
            const listParams = new URLSearchParams({
              owner: walletAddress,
            });
            const listRes = await fetch(
              `${savings_base_url}/v1/account.withdrawals.listPendingWithdrawals?${listParams.toString()}`,
              {
                method: "GET",
                headers: {
                  "x-api-key": apiKey,
                  "Content-Type": "application/json",
                },
              },
            );

            if (listRes.ok) {
              const listData = await listRes.json();
              const pendingList: any[] =
                (listData as any)?.pendingWithdrawals ?? [];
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
                  mintAddress: matching.mintAddress,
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
                    }).catch(() => {}),
                  );
                }
              }

              if (syncPromises.length > 0) {
                await Promise.all(syncPromises);
              }
            }
          }
        }

        setPendingWithdrawals(
          mergePendingWithdrawals(dbUsdcItems, luloUsdcItems),
        );
      } catch (err: any) {
        setPendingError(err?.message ?? "Failed to load pending withdrawals");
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

    const apiKey = import.meta.env.VITE_LULO_API_KEY;
    if (!apiKey) {
      setError("Lulo API key is not configured (VITE_LULO_API_KEY)");
      return;
    }

    try {
      setPendingAction("deposit");

      const owner = selectedWallet.address;
      let feePayer = owner;
      let useGasSponsorship = false;
      const depositAmountStr = amount;

      try {
        const eligibilityResponse = await apiFetch("/gas-sponsorship/check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            privyUserId: user?.id,
            amountUSD: Number(depositAmountStr),
          }),
        });

        if (eligibilityResponse.ok) {
          const eligibility = await eligibilityResponse.json();
          if (!eligibility.allowed) {
            setError(
              eligibility.reason || "Transaction not allowed at this time.",
            );
            setPendingAction(null);
            return;
          }
          if (
            eligibility.sponsorshipAllowed !== false &&
            eligibility.feePayerAddress
          ) {
            useGasSponsorship = true;
            feePayer = eligibility.feePayerAddress;
          }
        }
      } catch {
        console.warn(
          "Gas sponsorship check failed, falling back to basic flow",
        );
      }

      const regularAmount = Number(depositAmountStr); // pass raw USDC amount, no 6-decimal conversion

      const res = await fetch(
        `${savings_base_url}/v1/generate.transactions.deposit`,
        {
          method: "POST",
          headers: {
            "x-api-key": apiKey,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            owner,
            feePayer,
            mintAddress: USDC_MINT,
            regularAmount,
            protectedAmount: 0,
            referrer: LULO_REFERRER,
          }),
        },
      );

      if (!res.ok) {
        throw new Error(`Failed to generate deposit transaction: ${res.status}`);
      }

      const data = await res.json();

      // Try a couple of reasonable shapes for the returned transaction payload
      const encodedTx: string | undefined =
        (data as any)?.transaction ||
        (data as any)?.tx ||
        (data as any)?.transactions?.[0]?.transaction;

      if (!encodedTx || typeof encodedTx !== "string") {
        throw new Error("Deposit transaction not found in Lulo response.");
      }

      const rawTx = Uint8Array.from(atob(encodedTx), (c) => c.charCodeAt(0));

      let signature = "";
      if (useGasSponsorship) {
        const { VersionedTransaction } = await import("@solana/web3.js");
        const transaction = VersionedTransaction.deserialize(rawTx);

        const signedTxResponse = await (selectedWallet as any).signTransaction({
          transaction: transaction.serialize(),
        });

        const serializedTransaction = Buffer.from(
          signedTxResponse.signedTransaction,
        ).toString("base64");

        const sponsorRes = await apiFetch(
          "/gas-sponsorship/sponsor-transaction",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ transaction: serializedTransaction }),
          },
        );

        if (!sponsorRes.ok) {
          let errText = await sponsorRes.text();
          try {
            errText = JSON.parse(errText).error || errText;
          } catch {
            // Keep raw text error when body is not JSON
          }
          throw new Error(`Sponsorship failed: ${errText}`);
        }

        const sponsorData = await sponsorRes.json();
        signature = sponsorData.transactionHash ?? "";
      } else {
        const result = await signAndSendTransaction({
          transaction: rawTx,
          wallet: selectedWallet,
        });
        signature = result?.signature?.toString() ?? "";
      }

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
        }).catch(() => {});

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
        }).catch(() => {});
      }
    } catch (err: any) {
      const msg = err?.message ?? "";
      const isCancelled = /reject|cancel|denied|refused|connect to wallet/i.test(
        msg,
      );
      setError(
        isCancelled
          ? "Cancelled transaction."
          : msg || "Failed to deposit into vault.",
      );
    } finally {
      setPendingAction(null);
    }
  };

  const handleCompleteWithdraw = async (withdrawal: PendingWithdrawalItem) => {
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

    const apiKey = import.meta.env.VITE_LULO_API_KEY;
    if (!apiKey) {
      setError("Lulo API key is not configured (VITE_LULO_API_KEY)");
      return;
    }

    const privyUserId = user?.id;
    if (!privyUserId) {
      setError("User not found when completing withdrawal.");
      return;
    }

    try {
      setPendingAction("complete");
      setClaimingWithdrawalId(withdrawal.withdrawalId);

      const owner = selectedWallet.address;
      let feePayer = owner;
      let useGasSponsorship = false;

      const actualAmount = withdrawal.nativeAmount
        ? Number(withdrawal.nativeAmount) / Math.pow(10, 6)
        : 0;

      try {
        const eligibilityResponse = await apiFetch("/gas-sponsorship/check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            privyUserId: user?.id,
            amountUSD: actualAmount,
          }),
        });

        if (eligibilityResponse.ok) {
          const eligibility = await eligibilityResponse.json();
          if (!eligibility.allowed) {
            setError(
              eligibility.reason || "Transaction not allowed at this time.",
            );
            setPendingAction(null);
            setClaimingWithdrawalId(null);
            return;
          }
          if (
            eligibility.sponsorshipAllowed !== false &&
            eligibility.feePayerAddress
          ) {
            useGasSponsorship = true;
            feePayer = eligibility.feePayerAddress;
          }
        }
      } catch {
        console.warn(
          "Gas sponsorship check failed, falling back to basic flow",
        );
      }

      const completeRes = await fetch(
        `${savings_base_url}/v1/generate.transactions.completeRegularWithdrawal`,
        {
          method: "POST",
          headers: {
            "x-api-key": apiKey,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            owner,
            feePayer,
            pendingWithdrawalId: withdrawal.withdrawalId,
          }),
        },
      );

      if (!completeRes.ok) {
        throw new Error(
          `Failed to generate complete withdraw transaction: ${completeRes.status}`,
        );
      }

      const completeData = await completeRes.json();

      const completeEncodedTx: string | undefined =
        (completeData as any)?.transaction ||
        (completeData as any)?.tx ||
        (completeData as any)?.transactions?.[0]?.transaction;

      if (!completeEncodedTx || typeof completeEncodedTx !== "string") {
        throw new Error(
          "Complete withdraw transaction not found in Lulo response.",
        );
      }

      const completeRawTx = Uint8Array.from(atob(completeEncodedTx), (c) =>
        c.charCodeAt(0),
      );

      let signature = "";
      if (useGasSponsorship) {
        const { VersionedTransaction } = await import("@solana/web3.js");
        const transaction = VersionedTransaction.deserialize(completeRawTx);

        const signedTxResponse = await (selectedWallet as any).signTransaction({
          transaction: transaction.serialize(),
        });

        const serializedTransaction = Buffer.from(
          signedTxResponse.signedTransaction,
        ).toString("base64");

        const sponsorRes = await apiFetch(
          "/gas-sponsorship/sponsor-transaction",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ transaction: serializedTransaction }),
          },
        );

        if (!sponsorRes.ok) {
          let errText = await sponsorRes.text();
          try {
            errText = JSON.parse(errText).error || errText;
          } catch {
            // Keep raw text error when body is not JSON
          }
          throw new Error(`Sponsorship failed: ${errText}`);
        }

        const sponsorData = await sponsorRes.json();
        signature = sponsorData.transactionHash ?? "";
      } else {
        const result = await signAndSendTransaction({
          transaction: completeRawTx,
          wallet: selectedWallet,
        });
        signature = result?.signature?.toString() ?? "";
      }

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
      }).catch(() => {});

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
      }).catch(() => {});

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
      }).catch(() => {});

      setPendingWithdrawals((prev) =>
        prev.filter((item) => item.withdrawalId !== withdrawal.withdrawalId),
      );
      void fetchPosition({ silent: true, forceRefresh: true });
      void fetchPending({ silent: true });
      void invalidatePortfolioBalances();
    } catch (err: any) {
      const msg = err?.message ?? "";
      const isCancelled = /reject|cancel|denied|refused|connect to wallet/i.test(
        msg,
      );
      setError(
        isCancelled
          ? "Cancelled transaction."
          : msg || "Failed to complete withdrawal.",
      );
    } finally {
      setPendingAction(null);
      setClaimingWithdrawalId(null);
    }
  };

  const handleWithdraw = async () => {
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

    const apiKey = import.meta.env.VITE_LULO_API_KEY;
    if (!apiKey) {
      setError("Lulo API key is not configured (VITE_LULO_API_KEY)");
      return;
    }

    const knownWithdrawalIds = new Set(
      pendingWithdrawals.map((item) => item.withdrawalId),
    );

    try {
      setPendingAction("withdraw");

      const owner = selectedWallet.address;
      let feePayer = owner;
      let useGasSponsorship = false;
      const withdrawAmount = parsedAmount; // raw USDC amount, no 6-decimal conversion

      try {
        const eligibilityResponse = await apiFetch("/gas-sponsorship/check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            privyUserId: user?.id,
            amountUSD: withdrawAmount,
          }),
        });

        if (eligibilityResponse.ok) {
          const eligibility = await eligibilityResponse.json();
          if (!eligibility.allowed) {
            setError(
              eligibility.reason || "Transaction not allowed at this time.",
            );
            setPendingAction(null);
            return;
          }
          if (
            eligibility.sponsorshipAllowed !== false &&
            eligibility.feePayerAddress
          ) {
            useGasSponsorship = true;
            feePayer = eligibility.feePayerAddress;
          }
        }
      } catch {
        console.warn(
          "Gas sponsorship check failed, falling back to basic flow",
        );
      }

      // Phase 1: initiate regular withdraw
      const initRes = await fetch(
        `${savings_base_url}/v1/generate.transactions.initiateRegularWithdraw`,
        {
          method: "POST",
          headers: {
            "x-api-key": apiKey,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            owner,
            feePayer,
            mintAddress: USDC_MINT,
            amount: withdrawAmount,
          }),
        },
      );

      if (!initRes.ok) {
        throw new Error(
          `Failed to generate initiate withdraw transaction: ${initRes.status}`,
        );
      }

      const initData = await initRes.json();

      const initEncodedTx: string | undefined =
        (initData as any)?.transaction ||
        (initData as any)?.tx ||
        (initData as any)?.transactions?.[0]?.transaction;

      if (!initEncodedTx || typeof initEncodedTx !== "string") {
        throw new Error(
          "Initiate withdraw transaction not found in Lulo response.",
        );
      }

      const initRawTx = Uint8Array.from(atob(initEncodedTx), (c) =>
        c.charCodeAt(0),
      );

      let signature = "";
      if (useGasSponsorship) {
        const { VersionedTransaction } = await import("@solana/web3.js");
        const transaction = VersionedTransaction.deserialize(initRawTx);

        const signedTxResponse = await (selectedWallet as any).signTransaction({
          transaction: transaction.serialize(),
        });

        const serializedTransaction = Buffer.from(
          signedTxResponse.signedTransaction,
        ).toString("base64");

        const sponsorRes = await apiFetch(
          "/gas-sponsorship/sponsor-transaction",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ transaction: serializedTransaction }),
          },
        );

        if (!sponsorRes.ok) {
          let errText = await sponsorRes.text();
          try {
            errText = JSON.parse(errText).error || errText;
          } catch {
            // Keep raw text error when body is not JSON
          }
          throw new Error(`Sponsorship failed: ${errText}`);
        }

        const sponsorData = await sponsorRes.json();
        signature = sponsorData.transactionHash ?? "";
      } else {
        const result = await signAndSendTransaction({
          transaction: initRawTx,
          wallet: selectedWallet,
        });
        signature = result?.signature?.toString() ?? "";
      }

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
        const listRes = await fetch(
          `${savings_base_url}/v1/account.withdrawals.listPendingWithdrawals?${listParams.toString()}`,
          {
            method: "GET",
            headers: {
              "x-api-key": apiKey,
              "Content-Type": "application/json",
            },
          },
        );

        if (!listRes.ok) {
          showConfirmationPendingSuccess();
          return;
        }

        const listData = await listRes.json();
        const pendingList: any[] = Array.isArray(
          (listData as any)?.pendingWithdrawals,
        )
          ? (listData as any).pendingWithdrawals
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
            (a, b) => (b.createdTimestamp ?? 0) - (a.createdTimestamp ?? 0),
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
        }).catch(() => {});

        const timing = computePendingWithdrawalTiming({
          createdTimestampSec: createdSec,
          cooldownSeconds: cooldownSec,
        });

        const newPendingItem: PendingWithdrawalItem = {
          withdrawalId: Number(matching.withdrawalId),
          mintAddress: matching.mintAddress,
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
    } catch (err: any) {
      const msg = err?.message ?? "";
      const isCancelled = /reject|cancel|denied|refused|connect to wallet/i.test(
        msg,
      );
      setError(
        isCancelled
          ? "Cancelled transaction."
          : msg || "Failed to withdraw from vault.",
      );
    } finally {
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
