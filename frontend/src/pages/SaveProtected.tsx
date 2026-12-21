import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { usePrivy } from "@privy-io/react-auth";
import {
  useSignAndSendTransaction,
  useWallets as useSolanaWallets,
} from "@privy-io/react-auth/solana";
import { AppShell } from "@/components/layout/AppShell";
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
  type VaultActionMode,
  fetchVaultApy,
  parseVaultActionParam,
} from "@/utils/savingsHelpers";

const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const LULO_REFERRER = (
  import.meta.env.VITE_LULO_REFERRER ||
  "597T8XMSLJkt39cmTivoQdEBKyufXGipC2nKeJSzPmHe"
).trim();

interface LuloProtectedAccountResponse {
  pusdUsdBalance?: number;
  protectedInterestEarned?: number;
}

const SaveProtected = () => {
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
  const pendingActionRef = useRef<"deposit" | "withdraw" | "complete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successState, setSuccessState] = useState<{
    message: string;
    signature?: string;
  } | null>(null);

  const [positionLoading, setPositionLoading] = useState(false);
  const [positionError, setPositionError] = useState<string | null>(null);
  const [protectedBalance, setProtectedBalance] = useState<number | null>(null);
  const [protectedInterest, setProtectedInterest] = useState<number | null>(
    null,
  );
  const [usdcWalletBalance, setUsdcWalletBalance] = useState<number | null>(
    null,
  );
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setApyLoading(true);
    void fetchVaultApy("protected")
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

  const fetchAccount = useCallback(
    async (options?: { silent?: boolean; forceRefresh?: boolean }) => {
      const owner = walletAddress;

      if (!owner) return;

      try {
        if (!options?.silent) {
          setPositionLoading(true);
        }
        setPositionError(null);

        const params = new URLSearchParams({ owner });
        const res = await apiFetch(`/lulo/account?${params.toString()}`, {
          method: "GET",
        });

        if (!res.ok) {
          throw new Error(`Failed to fetch account: ${res.status}`);
        }

        const data = (await res.json()) as LuloProtectedAccountResponse;

        const protectedValue = data?.pusdUsdBalance;
        const protectedInterestEarned = data?.protectedInterestEarned;

        setProtectedBalance(
          typeof protectedValue === "number" ? protectedValue : 0,
        );
        setProtectedInterest(
          typeof protectedInterestEarned === "number"
            ? protectedInterestEarned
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
          owner,
          Boolean(options?.forceRefresh),
        );
        setUsdcWalletBalance(uiBalance);
      } catch {
        // Non-blocking; balance check will be skipped if fetch fails.
      }
    },
    [walletAddress],
  );

  useEffect(() => {
    void fetchAccount();
  }, [fetchAccount]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await fetchAccount({ silent: true, forceRefresh: true });
    } finally {
      setRefreshing(false);
    }
  }, [fetchAccount]);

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
      const protectedAmount = Number(depositAmountStr); // pass raw USDC amount, no 6-decimal conversion

      const txResult = await signAndSendLuloTransaction({
        wallet: selectedWallet,
        signAndSendTransaction,
        privyUserId: user?.id,
        amountUSD: protectedAmount,
        generatePath: "/lulo/generate/deposit",
        buildPayload: (feePayer) => ({
          owner,
          feePayer,
          mintAddress: USDC_MINT,
          regularAmount: 0,
          protectedAmount,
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
      void fetchAccount({ silent: true, forceRefresh: true });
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
            toAddress: "lulo_vault_protected",
            source: "save_protected_deposit",
          }),
        }).catch((err) => {
          console.error("[SaveProtected] Failed to record deposit transaction:", err);
        });

        void apiFetch("/savings-activity", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            privyUserId,
            vaultType: "protected",
            direction: "deposit",
            usdcAmount: depositAmountStr,
            walletAddress: owner,
            txSignature: signature,
            source: "save_protected_deposit",
          }),
        }).catch((err) => {
          console.error("[SaveProtected] Failed to record deposit savings activity:", err);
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

    if (protectedBalance === null || protectedBalance === 0) {
      setError("You have no shielded balance to withdraw.");
      return;
    }

    if (parsedAmount > protectedBalance) {
      setError(
        `Insufficient shielded balance. You have ${protectedBalance.toLocaleString(undefined, { maximumFractionDigits: 2 })} USDC available.`,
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

    try {
      pendingActionRef.current = "withdraw";
      setPendingAction("withdraw");

      const owner = selectedWallet.address;
      const withdrawAmountStr = amount;
      const withdrawAmount = Number(withdrawAmountStr); // pass raw USDC amount, no 6-decimal conversion

      const txResult = await signAndSendLuloTransaction({
        wallet: selectedWallet,
        signAndSendTransaction,
        privyUserId: user?.id,
        amountUSD: withdrawAmount,
        generatePath: "/lulo/generate/withdrawProtected",
        buildPayload: (feePayer) => ({
          owner,
          feePayer,
          mintAddress: USDC_MINT,
          amount: withdrawAmount,
        }),
        generateErrorLabel: "withdraw transaction",
        missingTxErrorMessage: "Withdraw transaction not found in Lulo response.",
      });

      if (txResult.blocked) {
        setError(txResult.reason);
        return;
      }

      const signature = txResult.signature;

      setAmount("");
      setSuccessState({
        message: "Withdrawal submitted.",
        signature: signature || undefined,
      });
      void fetchAccount({ silent: true, forceRefresh: true });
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
            amount: withdrawAmountStr,
            direction: "incoming",
            txSignature: signature,
            fromAddress: "lulo_vault_protected",
            toAddress: owner,
            source: "save_protected_withdraw",
          }),
        }).catch((err) => {
          console.error("[SaveProtected] Failed to record withdrawal transaction:", err);
        });

        void apiFetch("/savings-activity", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            privyUserId,
            vaultType: "protected",
            direction: "withdrawal",
            usdcAmount: withdrawAmountStr,
            walletAddress: owner,
            txSignature: signature,
            source: "save_protected_withdraw",
          }),
        }).catch((err) => {
          console.error("[SaveProtected] Failed to record withdrawal savings activity:", err);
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
          : msg || "Failed to withdraw from vault.",
      );
    } finally {
      pendingActionRef.current = null;
      setPendingAction(null);
    }
  };

  const actionCard = (
    <VaultActionCard
      vaultType="protected"
      mode={mode}
      onModeChange={handleModeChange}
      amount={amount}
      onAmountChange={setAmount}
      walletBalance={usdcWalletBalance}
      vaultBalance={protectedBalance}
      apy={apy}
      pendingAction={pendingAction}
      error={error}
      success={successState}
      onDeposit={handleDeposit}
      onWithdraw={handleWithdraw}
    />
  );

  return (
    <AppShell subtitle="Shielded savings" maxWidth="default">
      <div className="space-y-6">
        <VaultHeader vaultType="protected" apy={apy} apyLoading={apyLoading} />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-6">
            <VaultPositionCard
              vaultType="protected"
              balance={protectedBalance}
              interestEarned={protectedInterest}
              loading={positionLoading}
              error={positionError}
              refreshing={refreshing}
              onRefresh={handleRefresh}
            />

            <div className="lg:hidden">{actionCard}</div>

            <VaultDetailsCard vaultType="protected" apy={apy} />
          </div>

          <aside className="hidden lg:block lg:col-span-4 lg:sticky lg:top-20">
            {actionCard}
          </aside>
        </div>
      </div>
    </AppShell>
  );
};

export default SaveProtected;
