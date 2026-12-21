import { FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  getEmbeddedConnectedWallet,
  usePrivy,
  useWallets as useEvmWallets,
} from "@privy-io/react-auth";
import { useWallets as useSolanaWallets } from "@privy-io/react-auth/solana";
import { ArrowLeft, ExternalLink, ShieldCheck } from "lucide-react";
import { formatEther, isAddress, parseEther, parseUnits } from "viem";
import { AppShell } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { arc, getArcPublicClient } from "@/config/arcChain";
import { useInvalidatePortfolioBalances } from "@/hooks/usePortfolioBalances";
import { useInvalidateTransactionHistory } from "@/hooks/useTransactionHistory";
import { cn } from "@/lib/utils";
import { apiFetch } from "@/services/apiClient";
import {
  fetchSolanaSolBalance,
  fetchSolanaUsdcBalance,
} from "@/services/solanaRpc";
import {
  computeSafeSendMax,
  parseSendWalletParams,
  truncateAddress,
  type TransferNetwork,
  type TransferToken,
} from "@/utils/moneyMovementHelpers";

const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"; // Solana USDC

function getSearchString(locationSearch: string): string {
  if (locationSearch) {
    return locationSearch;
  }
  if (typeof window !== "undefined" && window.location?.search) {
    return window.location.search;
  }
  return "";
}

function formatBalanceDisplay(
  balance: number | null,
  symbol: TransferToken,
  loading: boolean,
  hasWallet: boolean,
  maxDecimals: number,
): string {
  if (!hasWallet) {
    return "—";
  }
  if (loading && balance === null) {
    return "Loading...";
  }
  if (balance === null || !Number.isFinite(balance)) {
    return "—";
  }
  return `${balance.toLocaleString("en-US", {
    maximumFractionDigits: maxDecimals,
  })} ${symbol}`;
}

const SendWallet = () => {
  const location = useLocation();
  const amountInputId = useId();
  const addressInputId = useId();

  const { user } = usePrivy();
  const { wallets: solanaWallets } = useSolanaWallets();
  const { wallets: evmWallets } = useEvmWallets();
  const invalidateTxHistory = useInvalidateTransactionHistory();
  const invalidatePortfolioBalances = useInvalidatePortfolioBalances();

  const selectedSolanaWallet = solanaWallets[0];
  const solanaAddress = selectedSolanaWallet?.address ?? "";
  const selectedEvmWallet =
    getEmbeddedConnectedWallet(evmWallets) || evmWallets[0];
  const evmAddress = selectedEvmWallet?.address ?? "";

  const [network, setNetwork] = useState<TransferNetwork>(() => {
    const parsed = parseSendWalletParams(getSearchString(location.search));
    return parsed.network ?? "solana";
  });
  const [token, setToken] = useState<TransferToken>(() => {
    const parsed = parseSendWalletParams(getSearchString(location.search));
    if (parsed.network === "arc") {
      return "USDC";
    }
    return parsed.token ?? "SOL";
  });
  const [address, setAddress] = useState<string>(() => {
    const parsed = parseSendWalletParams(getSearchString(location.search));
    return parsed.address ?? "";
  });
  const [amount, setAmount] = useState<string>(() => {
    const parsed = parseSendWalletParams(getSearchString(location.search));
    return parsed.amount ?? "";
  });

  const networkRef = useRef<TransferNetwork>(network);
  networkRef.current = network;

  // Sync MCP deep-link query params when location.search updates
  useEffect(() => {
    const parsed = parseSendWalletParams(getSearchString(location.search));
    if (parsed.network !== null) {
      setNetwork(parsed.network);
    }
    if (parsed.network === "arc") {
      setToken("USDC");
    } else if (
      parsed.token !== null &&
      (parsed.network === "solana" || networkRef.current !== "arc")
    ) {
      setToken(parsed.token);
    }
    if (parsed.address !== null) {
      setAddress(parsed.address);
    }
    if (parsed.amount !== null) {
      setAmount(parsed.amount);
    }
  }, [location.search]);

  const [arcBalance, setArcBalance] = useState<number | null>(null);
  const [solanaUsdcBalance, setSolanaUsdcBalance] = useState<number | null>(
    null,
  );
  const [solanaSolBalance, setSolanaSolBalance] = useState<number | null>(null);
  const [balanceLoading, setBalanceLoading] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [txDetails, setTxDetails] = useState<{
    hash: string;
    explorerUrl: string;
  } | null>(null);
  const [sponsorshipMessage, setSponsorshipMessage] = useState<string | null>(
    null,
  );

  const balanceRequestIdRef = useRef(0);

  const fetchActiveBalance = useCallback(
    async (forceRefresh = false) => {
      const requestId = ++balanceRequestIdRef.current;

      if (network === "arc") {
        if (!evmAddress) {
          setArcBalance(null);
          setBalanceLoading(false);
          return;
        }
        setBalanceLoading(true);
        try {
          const client = getArcPublicClient();
          const raw = await client.getBalance({
            address: evmAddress as `0x${string}`,
          });
          if (balanceRequestIdRef.current === requestId) {
            setArcBalance(Number(formatEther(raw)));
          }
        } catch (err) {
          console.warn("[SendWallet] Failed to fetch Arc balance:", err);
          if (balanceRequestIdRef.current === requestId) {
            setArcBalance(null);
          }
        } finally {
          if (balanceRequestIdRef.current === requestId) {
            setBalanceLoading(false);
          }
        }
        return;
      }

      if (!solanaAddress) {
        setSolanaUsdcBalance(null);
        setSolanaSolBalance(null);
        setBalanceLoading(false);
        return;
      }

      setBalanceLoading(true);
      try {
        const [usdcResult, solResult] = await Promise.allSettled([
          fetchSolanaUsdcBalance(solanaAddress, forceRefresh),
          fetchSolanaSolBalance(solanaAddress, forceRefresh),
        ]);
        if (balanceRequestIdRef.current !== requestId) {
          return;
        }
        if (usdcResult.status === "fulfilled") {
          setSolanaUsdcBalance(usdcResult.value);
        } else {
          console.warn(
            "[SendWallet] Failed to fetch Solana USDC balance:",
            usdcResult.reason,
          );
          setSolanaUsdcBalance(null);
        }
        if (solResult.status === "fulfilled") {
          setSolanaSolBalance(solResult.value);
        } else {
          console.warn(
            "[SendWallet] Failed to fetch Solana SOL balance:",
            solResult.reason,
          );
          setSolanaSolBalance(null);
        }
      } finally {
        if (balanceRequestIdRef.current === requestId) {
          setBalanceLoading(false);
        }
      }
    },
    [network, solanaAddress, evmAddress],
  );

  useEffect(() => {
    void fetchActiveBalance(false);
  }, [fetchActiveBalance]);

  const handleNetworkChange = (nextNetwork: TransferNetwork) => {
    setNetwork(nextNetwork);
    if (nextNetwork === "arc") {
      setToken("USDC");
    } else if (token !== "SOL" && token !== "USDC") {
      setToken("SOL");
    }
    setError(null);
    setSponsorshipMessage(null);
  };

  const handleTokenChange = (nextToken: TransferToken) => {
    if (network === "arc") {
      setToken("USDC");
      return;
    }
    setToken(nextToken);
    setError(null);
    setSponsorshipMessage(null);
  };

  const activeToken: TransferToken = network === "arc" ? "USDC" : token;
  const activeBalance =
    network === "arc"
      ? arcBalance
      : activeToken === "SOL"
        ? solanaSolBalance
        : solanaUsdcBalance;

  const maxSendAmount =
    network === "arc"
      ? computeSafeSendMax(arcBalance, { gasReserve: 0.001, maxDecimals: 4 })
      : activeToken === "SOL"
        ? computeSafeSendMax(solanaSolBalance, {
            gasReserve: 0.005,
            maxDecimals: 4,
          })
        : computeSafeSendMax(solanaUsdcBalance, {
            gasReserve: 0,
            maxDecimals: 6,
          });

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setTxDetails(null);
    setSponsorshipMessage(null);

    const parsedAmount = Number(amount);
    if (!amount || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError("Please enter a valid amount.");
      return;
    }

    const trimmedAddress = address.trim();
    if (!trimmedAddress) {
      setError("Please enter a recipient wallet address.");
      return;
    }

    // ── ARC BLOCKCHAIN FLOW ──────────────────────────────────────────────
    if (network === "arc") {
      if (!isAddress(trimmedAddress)) {
        setError(
          "Please enter a valid Arc (EVM) wallet address starting with 0x (42 characters).",
        );
        return;
      }

      if (!selectedEvmWallet?.address) {
        setError("No EVM wallet found. Please make sure you are logged in.");
        return;
      }

      try {
        setLoading(true);

        const publicClient = getArcPublicClient();
        // Arc treats USDC as its native currency with 18 decimals at the EVM execution level
        const rawWei = parseEther(amount.trim());

        // Pre-flight balance check using dedicated Arc RPC
        try {
          const balanceWei = await publicClient.getBalance({
            address: selectedEvmWallet.address as `0x${string}`,
          });
          if (balanceWei < rawWei) {
            setError(
              `Insufficient Arc USDC balance. You have ${Number(formatEther(balanceWei)).toFixed(4)} USDC.`,
            );
            setLoading(false);
            return;
          }
        } catch (balErr) {
          console.warn(
            "[SendWallet] Could not pre-verify Arc balance:",
            balErr,
          );
        }

        // Switch to Arc network if needed
        if (selectedEvmWallet.chainId !== `eip155:${arc.id}`) {
          try {
            await selectedEvmWallet.switchChain(arc.id);
          } catch (switchErr: unknown) {
            console.warn("[SendWallet] Notice switching to Arc:", switchErr);
            setError(
              "Unable to switch to the Arc network. Transfer cancelled to protect your funds.",
            );
            return;
          }
        }

        const provider = await selectedEvmWallet.getEthereumProvider();
        const currentChainId = Number(
          await provider.request({ method: "eth_chainId" }),
        );
        if (currentChainId !== arc.id) {
          setError(
            "Unable to switch to the Arc network. Transfer cancelled to protect your funds.",
          );
          return;
        }

        const txHash = (await provider.request({
          method: "eth_sendTransaction",
          params: [
            {
              from: selectedEvmWallet.address,
              to: trimmedAddress,
              value: `0x${rawWei.toString(16)}`,
            },
          ],
        })) as string;

        const explorerUrl = `https://explorer.arc.io/tx/${txHash}`;
        setSuccess(
          `Transaction broadcast! Confirming on Arc... Hash: ${txHash}`,
        );
        setTxDetails({ hash: txHash, explorerUrl });

        // Wait for confirmation via dedicated Arc RPC
        try {
          await publicClient.waitForTransactionReceipt({
            hash: txHash as `0x${string}`,
          });
          setSuccess(
            `Transaction confirmed successfully on Arc! Hash: ${txHash}`,
          );
        } catch (receiptErr) {
          console.warn(
            "[SendWallet] Wait for receipt timed out or failed:",
            receiptErr,
          );
          setSuccess(`Transaction submitted! Hash: ${txHash}`);
        }

        void fetchActiveBalance(true);

        // Record in backend transaction history
        const privyUserId = user?.id;
        if (privyUserId) {
          void apiFetch("/transactions", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              privyUserId,
              chainType: "arc",
              assetSymbol: "USDC",
              amount: amount.trim(),
              direction: "outgoing",
              txSignature: txHash || null,
              fromAddress: selectedEvmWallet.address,
              toAddress: trimmedAddress,
              source: "send_wallet",
            }),
          }).finally(() => {
            void invalidateTxHistory();
            void invalidatePortfolioBalances();
          });
        } else {
          void invalidateTxHistory();
          void invalidatePortfolioBalances();
        }
      } catch (err: unknown) {
        console.error("[SendWallet] Arc transfer error:", err);
        const errMsg = err instanceof Error ? err.message : String(err);
        setError(errMsg || "Failed to send Arc transaction.");
      } finally {
        setLoading(false);
      }
      return;
    }

    // ── SOLANA BLOCKCHAIN FLOW ───────────────────────────────────────────
    if (network !== "solana") {
      setError("This flow currently supports Solana and Arc.");
      return;
    }

    // Use the first Solana wallet - if it's embedded, sponsorship will work
    // If it's external, Privy will throw the error
    if (!selectedSolanaWallet?.address) {
      setError(
        "No Solana wallet found. Please make sure your wallet is connected.",
      );
      return;
    }

    try {
      setLoading(true);

      let useGasSponsorship = false;
      let feePayerAddress = "";

      // Check gas sponsorship eligibility first
      try {
        const eligibilityResponse = await apiFetch("/gas-sponsorship/check", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            privyUserId: user?.id,
            amountUSD: Number(amount),
          }),
        });

        if (!eligibilityResponse.ok) {
          console.error(
            "Eligibility check failed:",
            await eligibilityResponse.text(),
          );
          setError(
            "Unable to verify transaction eligibility. Please try again.",
          );
          return;
        }

        const eligibility = await eligibilityResponse.json();

        if (!eligibility.allowed) {
          setError(
            eligibility.reason || "Transaction not allowed at this time.",
          );
          return;
        }

        if (eligibility.sponsorshipAllowed === false) {
          setSponsorshipMessage(
            eligibility.reason ||
              "This amount is above the limit for gas sponsorship. Network fees will be paid from your wallet.",
          );
        } else if (eligibility.feePayerAddress) {
          useGasSponsorship = true;
          feePayerAddress = eligibility.feePayerAddress;
        }
      } catch (eligibilityError) {
        console.error("Eligibility check error:", eligibilityError);
        // Continue anyway - don't block transaction if eligibility check fails
        console.warn(
          "Proceeding with transaction despite eligibility check failure",
        );
      }

      const {
        PublicKey,
        Transaction,
        VersionedTransaction,
        TransactionMessage,
        SystemProgram,
        LAMPORTS_PER_SOL,
      } = await import("@solana/web3.js");
      const {
        getAssociatedTokenAddress,
        createTransferInstruction,
        createAssociatedTokenAccountInstruction,
      } = await import("@solana/spl-token");

      const { getSolanaConnection } = await import("@/services/solanaRpc");
      const connection = getSolanaConnection("mainnet-beta");

      const fromPubkey = new PublicKey(selectedSolanaWallet.address);
      const toPubkey = new PublicKey(trimmedAddress);

      const { blockhash, lastValidBlockHeight } =
        await connection.getLatestBlockhash("confirmed");

      const amountNumber = Number(amount);
      const instructions: Array<
        InstanceType<typeof Transaction>["instructions"][number]
      > = [];

      if (activeToken === "SOL") {
        // 9 decimals for SOL (exact BigInt scaling avoids float truncation like 4.1 * 1e9)
        const rawAmount = parseUnits(amount.trim(), 9);
        const transferIx = SystemProgram.transfer({
          fromPubkey,
          toPubkey,
          lamports: rawAmount,
        });
        instructions.push(transferIx);
      } else {
        const usdcMint = new PublicKey(USDC_MINT);
        const fromTokenAccount = await getAssociatedTokenAddress(
          usdcMint,
          fromPubkey,
        );
        const toTokenAccount = await getAssociatedTokenAddress(
          usdcMint,
          toPubkey,
        );

        // USDC has 6 decimals on Solana (exact BigInt scaling avoids float truncation like 4.1 * 1e6 -> 4099999)
        const rawAmount = parseUnits(amount.trim(), 6);

        // Check if recipient's token account exists, create it if not
        const toAccountInfo = await connection.getAccountInfo(toTokenAccount);
        if (!toAccountInfo) {
          const createAccountIx = createAssociatedTokenAccountInstruction(
            fromPubkey, // payer
            toTokenAccount, // associated token account
            toPubkey, // owner
            usdcMint, // mint
          );
          instructions.push(createAccountIx);
        }

        // Add the transfer instruction
        const transferIx = createTransferInstruction(
          fromTokenAccount,
          toTokenAccount,
          fromPubkey,
          rawAmount,
        );
        instructions.push(transferIx);
      }

      // Security: Strip CloseAccount instructions to prevent rent refund exploitation
      // See: https://docs.privy.io/wallets/gas-and-asset-management/gas/security
      const filteredInstructions = instructions.filter((instruction) => {
        // CloseAccount instruction has discriminator 0x0a (10 in decimal)
        if (instruction.data && instruction.data.length > 0) {
          const discriminator = instruction.data[0];
          return discriminator !== 0x0a;
        }
        return true;
      });

      let signature = "";

      if (useGasSponsorship) {
        const message = new TransactionMessage({
          payerKey: new PublicKey(feePayerAddress),
          recentBlockhash: blockhash,
          instructions: filteredInstructions,
        }).compileToV0Message();

        const versionedTransaction = new VersionedTransaction(message);

        // Use native signTransaction to apply the user's signature.
        // We do NOT broadcast it here; we just serialize the signed transaction to send to backend.
        const signedTxResponse = await selectedSolanaWallet.signTransaction({
          transaction: versionedTransaction.serialize(),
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
            const errObj = JSON.parse(errText) as { error?: string };
            errText = errObj.error || errText;
          } catch {
            // Ignore JSON parse failure, keep raw errText
          }
          throw new Error(`Sponsorship failed: ${errText}`);
        }

        const sponsorData = await sponsorRes.json();
        signature = sponsorData.transactionHash;
      } else {
        const transaction = new Transaction();
        transaction.feePayer = fromPubkey;
        transaction.recentBlockhash = blockhash;

        for (const ix of filteredInstructions) {
          transaction.add(ix);
        }

        // Use Privy wallet client to sign and send transaction
        const signedTxResponse = await selectedSolanaWallet.signTransaction({
          transaction: transaction.serialize({ requireAllSignatures: false }),
        });

        signature = await connection.sendRawTransaction(
          signedTxResponse.signedTransaction,
        );
      }

      // Wait for confirmation with a more robust approach
      try {
        await connection.confirmTransaction(
          {
            signature,
            blockhash: blockhash,
            lastValidBlockHeight: lastValidBlockHeight,
          },
          "confirmed",
        );
      } catch (confirmError: unknown) {
        console.warn(
          "Confirmation wait timed out or failed, checking status manually:",
          confirmError,
        );

        // Manual status check if confirmTransaction fails/times out
        const status = await connection.getSignatureStatus(signature);
        const hasSucceeded =
          status.value?.confirmationStatus === "confirmed" ||
          status.value?.confirmationStatus === "finalized";

        // If it's not confirmed yet but we don't have an error, it might still be in progress
        // But for the user, if we have a signature and no clear failure, we should be optimistic
        // or at least not show a scary "unknown" error if it's already in the ledger.
        if (!hasSucceeded && status.value?.err) {
          throw new Error(
            `Transaction failed: ${JSON.stringify(status.value.err)}`,
          );
        }

        // If we have a status value at all (even "processed"), it's likely fine
        if (!status.value) {
          console.error("No status found for signature after timeout");
        }
      }

      const explorerUrl = `https://solscan.io/tx/${signature}`;
      setSuccess(`Transaction submitted successfully! Hash: ${signature}`);
      setTxDetails({ hash: signature, explorerUrl });

      void fetchActiveBalance(true);

      // Fire-and-forget call to backend to record this outgoing transaction
      // If the user is not available, we skip recording rather than blocking the UI.
      const privyUserId = user?.id;
      if (privyUserId) {
        void apiFetch("/transactions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            privyUserId,
            chainType: "solana",
            assetSymbol: activeToken,
            amount: amount.trim(),
            direction: "outgoing",
            txSignature: signature || null,
            fromAddress: selectedSolanaWallet.address,
            toAddress: trimmedAddress,
            source: "send_wallet",
          }),
        }).finally(() => {
          void invalidateTxHistory();
          void invalidatePortfolioBalances();
        });
      } else {
        void invalidateTxHistory();
        void invalidatePortfolioBalances();
      }
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      setError(errMsg || "Failed to send transaction.");
    } finally {
      setLoading(false);
    }
  };

  const hasActiveWallet =
    network === "arc" ? Boolean(evmAddress) : Boolean(solanaAddress);
  const availableDisplay = formatBalanceDisplay(
    activeBalance,
    activeToken,
    balanceLoading,
    hasActiveWallet,
    network === "solana" && activeToken === "USDC" ? 6 : 4,
  );
  const parsedPreviewAmount = Number(amount);
  const hasValidPreviewAmount =
    amount.trim().length > 0 &&
    Number.isFinite(parsedPreviewAmount) &&
    parsedPreviewAmount > 0;

  return (
    <AppShell subtitle="Send to wallet" maxWidth="default">
      <div className="space-y-6">
        <header className="space-y-4">
          <Link
            to="/send"
            className="inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Back to Send</span>
          </Link>

          <div className="rounded-2xl border border-border bg-brand-bg p-6 sm:p-8 space-y-2.5">
            <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
              WALLET TRANSFER
            </p>
            <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-foreground">
              Send to wallet
            </h1>
            <p className="text-sm text-muted-foreground max-w-2xl leading-relaxed">
              Send USDC or SOL directly to an external Solana or Arc wallet address.
            </p>
          </div>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Bone White transfer form */}
          <div className="lg:col-span-8 rounded-2xl border border-border bg-card p-6 space-y-5">
            <form className="space-y-5" onSubmit={handleSubmit} noValidate>
              {/* Network & Asset Selectors */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <span className="text-xs font-medium text-foreground block">
                    Network
                  </span>
                  <div
                    role="group"
                    aria-label="Network"
                    className="grid grid-cols-2 gap-1 rounded-full border border-border bg-muted p-1"
                  >
                    <button
                      type="button"
                      aria-pressed={network === "solana"}
                      disabled={loading}
                      onClick={() => handleNetworkChange("solana")}
                      className={cn(
                        "rounded-full py-2 px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
                        network === "solana"
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      Solana
                    </button>
                    <button
                      type="button"
                      aria-pressed={network === "arc"}
                      disabled={loading}
                      onClick={() => handleNetworkChange("arc")}
                      className={cn(
                        "rounded-full py-2 px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
                        network === "arc"
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      Arc
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-medium text-foreground block">
                    Asset
                  </span>
                  {network === "solana" ? (
                    <div
                      role="group"
                      aria-label="Asset"
                      className="grid grid-cols-2 gap-1 rounded-full border border-border bg-muted p-1"
                    >
                      <button
                        type="button"
                        aria-pressed={activeToken === "USDC"}
                        disabled={loading}
                        onClick={() => handleTokenChange("USDC")}
                        className={cn(
                          "rounded-full py-2 px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
                          activeToken === "USDC"
                            ? "bg-card text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        USDC
                      </button>
                      <button
                        type="button"
                        aria-pressed={activeToken === "SOL"}
                        disabled={loading}
                        onClick={() => handleTokenChange("SOL")}
                        className={cn(
                          "rounded-full py-2 px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
                          activeToken === "SOL"
                            ? "bg-card text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        SOL
                      </button>
                    </div>
                  ) : (
                    <div className="flex h-[42px] items-center">
                      <span className="inline-flex items-center rounded-full border border-border bg-muted px-3.5 py-1.5 text-xs font-medium text-foreground">
                        USDC (Native)
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Amount Input */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label
                    htmlFor={amountInputId}
                    className="text-xs font-medium text-foreground"
                  >
                    Amount ({activeToken})
                  </Label>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span>
                      Available:{" "}
                      <span className="font-mono tabular-nums font-medium text-foreground">
                        {availableDisplay}
                      </span>
                    </span>
                    <button
                      type="button"
                      disabled={maxSendAmount === "" || loading}
                      onClick={() => {
                        if (maxSendAmount) {
                          setAmount(maxSendAmount);
                        }
                      }}
                      className={cn(
                        "rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-45",
                        maxSendAmount !== "" && amount === maxSendAmount
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-background text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                      )}
                    >
                      Max
                    </button>
                  </div>
                </div>

                <div className="relative">
                  <Input
                    id={amountInputId}
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    placeholder="0.00"
                    disabled={loading}
                    className="h-12 pr-20 rounded-xl bg-background border-border text-xl md:text-xl font-mono tabular-nums"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                  <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-xs font-mono font-medium text-muted-foreground">
                    {activeToken}
                  </span>
                </div>
              </div>

              {/* Recipient Address Input */}
              <div className="space-y-2">
                <Label
                  htmlFor={addressInputId}
                  className="text-xs font-medium text-foreground"
                >
                  {network === "arc"
                    ? "Recipient Arc (EVM) wallet address"
                    : "Recipient Solana wallet address"}
                </Label>
                <Input
                  id={addressInputId}
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  disabled={loading}
                  placeholder={
                    network === "arc"
                      ? "0x... (42-character EVM address)"
                      : "Paste the recipient's Solana wallet address"
                  }
                  className="h-11 rounded-xl bg-background border-border font-mono text-sm"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                />
              </div>

              {sponsorshipMessage && !error && (
                <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                  {sponsorshipMessage}
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive dark:text-red-400 leading-relaxed"
                >
                  {error}
                </div>
              )}

              {success && (
                <div
                  role="status"
                  className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-emerald-700 dark:text-emerald-400 space-y-2"
                >
                  <p className="text-xs font-medium break-all leading-relaxed">
                    {success}
                  </p>
                  {txDetails?.explorerUrl && (
                    <a
                      href={txDetails.explorerUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-medium underline underline-offset-2 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                    >
                      <span>View on block explorer</span>
                      <ExternalLink
                        className="h-3.5 w-3.5 shrink-0"
                        aria-hidden="true"
                      />
                    </a>
                  )}
                </div>
              )}

              <div className="pt-1">
                <Button
                  type="submit"
                  className="w-full h-11 rounded-full font-semibold"
                  disabled={loading}
                >
                  {loading ? "Sending..." : "Send"}
                </Button>
              </div>
            </form>
          </div>

          {/* Right: Sticky Transfer Summary Card */}
          <aside className="lg:col-span-4 lg:sticky lg:top-20 rounded-2xl border border-border bg-card p-6 space-y-4">
            <div className="space-y-1">
              <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                PREVIEW
              </p>
              <h2 className="text-base font-semibold tracking-tight text-foreground">
                Transfer summary
              </h2>
            </div>

            <dl className="divide-y divide-border text-xs">
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Network</dt>
                <dd className="font-medium text-foreground">
                  {network === "arc" ? "Arc" : "Solana"}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Asset</dt>
                <dd className="font-medium text-foreground">
                  {network === "arc" ? "USDC (Native)" : activeToken}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Amount</dt>
                <dd className="font-mono tabular-nums font-medium text-foreground">
                  {hasValidPreviewAmount
                    ? `${amount.trim()} ${activeToken}`
                    : "—"}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Recipient</dt>
                <dd className="font-mono text-foreground">
                  {address.trim() ? truncateAddress(address.trim()) : "—"}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Network fees</dt>
                <dd className="text-right font-medium text-foreground">
                  {network === "arc"
                    ? "Paid in USDC"
                    : "Sponsored when eligible"}
                </dd>
              </div>
            </dl>

            <div className="rounded-xl border border-border bg-muted/40 px-3.5 py-2.5 flex items-start gap-2.5 text-[11px] text-muted-foreground leading-relaxed">
              <ShieldCheck
                className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400 mt-0.5"
                aria-hidden="true"
              />
              <p>
                Verify the recipient address and network before sending.
                On-chain transfers cannot be reversed once confirmed.
              </p>
            </div>
          </aside>
        </div>
      </div>
    </AppShell>
  );
};

export default SendWallet;
