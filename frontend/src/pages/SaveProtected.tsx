import { FormEvent, useCallback, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { usePrivy } from "@privy-io/react-auth";
import {
  useSignAndSendTransaction,
  useWallets as useSolanaWallets,
} from "@privy-io/react-auth/solana";
import { Buffer } from "buffer";
import { AppShell } from "@/components/layout/AppShell";
import { VaultActionCard } from "@/components/savings/VaultActionCard";
import { VaultDetailsCard } from "@/components/savings/VaultDetailsCard";
import { VaultHeader } from "@/components/savings/VaultHeader";
import { VaultPositionCard } from "@/components/savings/VaultPositionCard";
import { useInvalidatePortfolioBalances } from "@/hooks/usePortfolioBalances";
import { apiFetch } from "@/services/apiClient";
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
const savings_base_url = "https://api.lulo.fi";

type SolanaWallet = ReturnType<typeof useSolanaWallets>["wallets"][number];

const SaveProtected = () => {
  const location = useLocation();
  const { user } = usePrivy();
  const { signAndSendTransaction } = useSignAndSendTransaction();
  const { wallets } = useSolanaWallets();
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
      const selectedWallet = wallets[0];
      const owner = selectedWallet?.address;

      if (!owner) return;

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

        const url = new URL(`${savings_base_url}/v1/account.getAccount`);
        url.searchParams.set("owner", owner);

        const res = await fetch(url.toString(), {
          method: "GET",
          headers: {
            "x-api-key": apiKey,
            "Content-Type": "application/json",
          },
        });

        if (!res.ok) {
          throw new Error(`Failed to fetch account: ${res.status}`);
        }

        const data = await res.json();

        const protectedValue: number | undefined = (data as any)?.pusdUsdBalance;
        const protectedInterestEarned: number | undefined = (data as any)
          ?.protectedInterestEarned;

        setProtectedBalance(
          typeof protectedValue === "number" ? protectedValue : 0,
        );
        setProtectedInterest(
          typeof protectedInterestEarned === "number"
            ? protectedInterestEarned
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
          owner,
          Boolean(options?.forceRefresh),
        );
        setUsdcWalletBalance(uiBalance);
      } catch {
        // Non-blocking; balance check will be skipped if fetch fails.
      }
    },
    [wallets],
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

  const checkGasSponsorship = async (owner: string, amountUSD: number) => {
    let feePayer = owner;
    let useGasSponsorship = false;

    try {
      const eligibilityResponse = await apiFetch("/gas-sponsorship/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          privyUserId: user?.id,
          amountUSD,
        }),
      });

      if (eligibilityResponse.ok) {
        const eligibility = await eligibilityResponse.json();
        if (!eligibility.allowed) {
          return {
            blockedReason:
              eligibility.reason || "Transaction not allowed at this time.",
            feePayer,
            useGasSponsorship,
          };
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
      console.warn("Gas sponsorship check failed, falling back to basic flow");
    }

    return {
      blockedReason: null as string | null,
      feePayer,
      useGasSponsorship,
    };
  };

  const signAndSubmitTransaction = async (
    encodedTx: string,
    selectedWallet: SolanaWallet,
    useGasSponsorship: boolean,
  ): Promise<string> => {
    const rawTx = Uint8Array.from(atob(encodedTx), (c) => c.charCodeAt(0));

    if (useGasSponsorship) {
      const { VersionedTransaction } = await import("@solana/web3.js");
      const transaction = VersionedTransaction.deserialize(rawTx);

      // Use native signTransaction to apply the user's signature.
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
          const errObj = JSON.parse(errText);
          errText = errObj.error || errText;
        } catch {
          // Keep raw text error when body is not JSON
        }
        throw new Error(`Sponsorship failed: ${errText}`);
      }

      const sponsorData = await sponsorRes.json();
      return sponsorData.transactionHash ?? "";
    }

    const result = await signAndSendTransaction({
      transaction: rawTx,
      wallet: selectedWallet,
    });
    return result?.signature?.toString() ?? "";
  };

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
      const depositAmountStr = amount;
      const protectedAmount = Number(depositAmountStr); // pass raw USDC amount, no 6-decimal conversion

      const sponsorship = await checkGasSponsorship(owner, protectedAmount);
      if (sponsorship.blockedReason) {
        setError(sponsorship.blockedReason);
        return;
      }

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
            feePayer: sponsorship.feePayer,
            mintAddress: USDC_MINT,
            regularAmount: 0,
            protectedAmount,
            referrer: LULO_REFERRER,
          }),
        },
      );

      if (!res.ok) {
        throw new Error(`Failed to generate deposit transaction: ${res.status}`);
      }

      const data = await res.json();

      const encodedTx: string | undefined =
        (data as any)?.transaction ||
        (data as any)?.tx ||
        (data as any)?.transactions?.[0]?.transaction;

      if (!encodedTx || typeof encodedTx !== "string") {
        throw new Error("Deposit transaction not found in Lulo response.");
      }

      const signature = await signAndSubmitTransaction(
        encodedTx,
        selectedWallet,
        sponsorship.useGasSponsorship,
      );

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
        }).catch(() => {});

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

    const apiKey = import.meta.env.VITE_LULO_API_KEY;
    if (!apiKey) {
      setError("Lulo API key is not configured (VITE_LULO_API_KEY)");
      return;
    }

    try {
      setPendingAction("withdraw");

      const owner = selectedWallet.address;
      const withdrawAmountStr = amount;
      const withdrawAmount = Number(withdrawAmountStr); // pass raw USDC amount, no 6-decimal conversion

      const sponsorship = await checkGasSponsorship(owner, withdrawAmount);
      if (sponsorship.blockedReason) {
        setError(sponsorship.blockedReason);
        return;
      }

      const res = await fetch(
        `${savings_base_url}/v1/generate.transactions.withdrawProtected`,
        {
          method: "POST",
          headers: {
            "x-api-key": apiKey,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            owner,
            feePayer: sponsorship.feePayer,
            mintAddress: USDC_MINT,
            amount: withdrawAmount,
          }),
        },
      );

      if (!res.ok) {
        throw new Error(
          `Failed to generate withdraw transaction: ${res.status}`,
        );
      }

      const data = await res.json();

      const encodedTx: string | undefined =
        (data as any)?.transaction ||
        (data as any)?.tx ||
        (data as any)?.transactions?.[0]?.transaction;

      if (!encodedTx || typeof encodedTx !== "string") {
        throw new Error("Withdraw transaction not found in Lulo response.");
      }

      const signature = await signAndSubmitTransaction(
        encodedTx,
        selectedWallet,
        sponsorship.useGasSponsorship,
      );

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
        }).catch(() => {});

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
          : msg || "Failed to withdraw from vault.",
      );
    } finally {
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
