import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Copy,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import type { OnrampOrder } from "paj_ramp";
import { usePrivy, useWallets as useEvmWallets } from "@privy-io/react-auth";
import { useWallets as useSolanaWallets } from "@privy-io/react-auth/solana";
import { PajSessionModal } from "@/components/PajSessionModal";
import { PajKycModal, isPajKycError } from "@/components/PajKycModal";
import { AppShell } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { ARC_USDC_MINT } from "@/config/arcChain";
import { usePajSession } from "@/hooks/usePajSession";
import { useInvalidateTransactionHistory } from "@/hooks/useTransactionHistory";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { apiFetch } from "@/services/apiClient";
import { clearSession } from "@/services/pajSessionManager";
import {
  calculatePlatformFee,
  MARKUP_PERCENT,
  MIN_PLATFORM_FEE_USDC,
} from "@/utils/feeCalculator";
import {
  parseRampQueryParams,
  truncateAddress,
} from "@/utils/moneyMovementHelpers";

const NGN_PRESETS = [10000, 25000, 50000, 100000] as const;
const ONRAMP_SESSION_KEY = "corre_active_onramp_order";

interface StoredOnrampSession {
  order?: OnrampOrder;
  fee?: number;
  netUSDC?: number;
  network?: "solana" | "arc";
  savedAt?: number;
}

function readStoredOnrampSession(): StoredOnrampSession | null {
  try {
    const raw = sessionStorage.getItem(ONRAMP_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredOnrampSession;
    if (
      parsed?.order &&
      typeof parsed.savedAt === "number" &&
      Date.now() - parsed.savedAt < 30 * 60 * 1000
    ) {
      return parsed;
    }
    sessionStorage.removeItem(ONRAMP_SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
  return null;
}

function getSearchString(locationSearch: string): string {
  if (locationSearch) {
    return locationSearch;
  }
  if (typeof window !== "undefined" && window.location?.search) {
    return window.location.search;
  }
  return "";
}

const BuyUSDCNaira = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const amountInputId = useId();
  const { user } = usePrivy();
  const { wallets: evmWallets } = useEvmWallets();
  const { wallets: solanaWalletsList } = useSolanaWallets();

  const [network, setNetwork] = useState<"solana" | "arc">(() => {
    const stored = readStoredOnrampSession();
    if (stored?.network === "solana" || stored?.network === "arc") {
      return stored.network;
    }
    const parsed = parseRampQueryParams(getSearchString(location.search));
    return parsed.network ?? "solana";
  });
  const [amountNaira, setAmountNaira] = useState<string>(() => {
    const parsed = parseRampQueryParams(getSearchString(location.search));
    return parsed.amount ?? "";
  });

  const invalidateTxHistory = useInvalidateTransactionHistory();

  // PAJ Session Management
  const {
    sessionToken,
    userEmail,
    isModalOpen,
    requestSession,
    handleSessionSuccess,
    handleModalClose,
  } = usePajSession();
  const [isKycModalOpen, setIsKycModalOpen] = useState(false);
  const [kycPajToken, setKycPajToken] = useState<string | null>(null);
  const [reauthModalOpen, setReauthModalOpen] = useState(false);

  // Support URL param pre-selection (e.g. ?network=arc&amount=50000)
  useEffect(() => {
    const parsed = parseRampQueryParams(getSearchString(location.search));
    if (parsed.network !== null) {
      setNetwork(parsed.network);
    }
    if (parsed.amount !== null) {
      setAmountNaira(parsed.amount);
    }
  }, [location.search]);

  // Mirror Home.tsx & SendWallet.tsx: resolve Solana and Arc (EVM) wallets
  const linkedWallets = (user?.linkedAccounts ?? []).filter(
    (
      a,
    ): a is typeof a & { address?: string; chainType?: string; chain?: string } =>
      (a as { type?: string }).type === "wallet" ||
      (a as { type?: string }).type === "smart_wallet",
  );

  const linkedSolana = linkedWallets.filter(
    (a) => a.chainType === "solana" || a.chain === "solana",
  );
  const linkedEthereum = linkedWallets.filter(
    (a) =>
      a.chainType === "ethereum" ||
      a.chain === "ethereum" ||
      (typeof a.address === "string" && a.address.startsWith("0x")),
  );

  const solanaWallets = solanaWalletsList.length
    ? solanaWalletsList
    : evmWallets.filter(
        (w) => (w as { walletClientType?: string }).walletClientType === "solana",
      );

  const primarySolanaAddress: string | undefined =
    solanaWallets[0]?.address ??
    linkedSolana[0]?.address ??
    (!user?.wallet?.address?.startsWith("0x") ? user?.wallet?.address : undefined);

  const arcWallets = evmWallets.filter(
    (w) =>
      (w as { type?: string }).type === "ethereum" ||
      w.walletClientType === "ethereum" ||
      w.walletClientType === "privy" ||
      (typeof w.address === "string" && w.address.startsWith("0x")),
  );

  const primaryArcAddress: string | undefined =
    arcWallets[0]?.address ??
    linkedEthereum[0]?.address ??
    (user?.wallet?.address?.startsWith("0x") ? user.wallet.address : undefined);

  const activeRecipientAddress =
    network === "arc" ? primaryArcAddress : primarySolanaAddress;

  const [baseRate, setBaseRate] = useState<number | null>(null);
  const [rateLoading, setRateLoading] = useState(true);
  const [estimatedUSDC, setEstimatedUSDC] = useState<string>("");

  const [creatingOrder, setCreatingOrder] = useState(false);
  const creatingOrderRef = useRef(false);
  const [order, setOrder] = useState<OnrampOrder | null>(() => {
    const stored = readStoredOnrampSession();
    return stored?.order ?? null;
  });
  const [orderError, setOrderError] = useState("");
  // Store calculated values at order-creation time for the success screen
  const [orderPlatformFee, setOrderPlatformFee] = useState<number>(() => {
    const stored = readStoredOnrampSession();
    return typeof stored?.fee === "number" ? stored.fee : 0;
  });
  const [orderNetUSDC, setOrderNetUSDC] = useState<number>(() => {
    const stored = readStoredOnrampSession();
    return typeof stored?.netUSDC === "number" ? stored.netUSDC : 0;
  });

  // Ensure restored active order keeps its saved network even if URL params were present
  useEffect(() => {
    const stored = readStoredOnrampSession();
    if (stored?.order && (stored.network === "solana" || stored.network === "arc")) {
      setNetwork(stored.network);
    }
  }, []);

  useEffect(() => {
    const fetchBaseRate = async () => {
      try {
        const res = await apiFetch("/paj-ramp/rate/onRamp");
        if (res.ok) {
          const rateData = await res.json();
          if (rateData && rateData.rate) {
            setBaseRate(rateData.rate);
          }
        }
      } catch (err) {
        console.error("Failed to fetch base onramp rate:", err);
      } finally {
        setRateLoading(false);
      }
    };
    fetchBaseRate();
  }, []);

  // Calculate estimated USDC locally from the base rate — deducting the dynamic hybrid platform fee
  useEffect(() => {
    const numAmount = Number(amountNaira);
    if (
      !amountNaira.trim() ||
      !Number.isFinite(numAmount) ||
      numAmount < 1000 ||
      !baseRate
    ) {
      setEstimatedUSDC("");
      return;
    }
    const grossUSDC = numAmount / baseRate;
    const fee = calculatePlatformFee(grossUSDC);
    const netUSDC = Math.max(0, grossUSDC - fee);
    setEstimatedUSDC(netUSDC.toFixed(2));
  }, [amountNaira, baseRate]);

  const handleCopy = async (value: string, label: string) => {
    try {
      if (!navigator?.clipboard?.writeText) {
        throw new Error("Clipboard unavailable");
      }
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copied`, {
        description: `${value} copied to clipboard.`,
      });
    } catch {
      toast.error(`Unable to copy ${label.toLowerCase()}`, {
        description: "Please copy it manually.",
      });
    }
  };

  const handleBuy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingOrder || creatingOrderRef.current) return;
    setOrderError("");

    const walletAddress =
      network === "arc" ? primaryArcAddress : primarySolanaAddress;

    if (!walletAddress) {
      setOrderError(
        network === "arc"
          ? "No Arc wallet found. Please ensure your Arc wallet is connected."
          : "No Solana wallet found. Please connect your wallet.",
      );
      return;
    }

    // Validate address format based on chosen network
    if (network === "solana") {
      const base58Regex = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
      if (!base58Regex.test(walletAddress)) {
        console.error("Invalid Solana Base58 address format");
        setOrderError(
          `Invalid Solana wallet address format: "${walletAddress}". Please reconnect your wallet.`,
        );
        return;
      }
    } else {
      const evmRegex = /^0x[a-fA-F0-9]{40}$/;
      if (!evmRegex.test(walletAddress)) {
        console.error("Invalid Arc EVM address format");
        setOrderError(
          `Invalid Arc wallet address format: "${walletAddress}". Please reconnect your wallet.`,
        );
        return;
      }
    }

    const numAmount = Number(amountNaira);
    if (!amountNaira.trim() || !Number.isFinite(numAmount) || numAmount < 1000) {
      setOrderError("Amount must be at least ₦1,000.");
      return;
    }

    const USDC_SOLANA_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

    const orderChain = network === "arc" ? "ARC" : "SOLANA";
    const orderMint = network === "arc" ? ARC_USDC_MINT : USDC_SOLANA_MINT;

    creatingOrderRef.current = true;
    setCreatingOrder(true);
    try {
      // Request session token (will open modal if needed)
      let token = sessionToken;
      if (!token) {
        try {
          token = await requestSession();
        } catch (sessionErr: unknown) {
          const msg =
            sessionErr instanceof Error
              ? sessionErr.message
              : String(sessionErr);
          setOrderError(msg || "Session setup required. Please try again.");
          return;
        }
      }

      const orderRes = await apiFetch("/paj-ramp/onramp-order", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-paj-token": token,
        },
        body: JSON.stringify({
          fiatAmount: numAmount,
          recipient: walletAddress,
          mint: orderMint,
          chain: orderChain,
        }),
      });

      if (orderRes.status === 401) {
        if (userEmail) {
          clearSession(userEmail);
        }
        setReauthModalOpen(true);
        setOrderError("Your PAJ Ramp session expired. Please re-verify your email to continue.");
        return;
      }

      if (!orderRes.ok) {
        const errData = await orderRes.json().catch(() => null);
        const errMsg =
          errData?.error || errData?.message || "Failed to create order. Please try again.";
        if (isPajKycError(errData, errMsg)) {
          setKycPajToken(token);
          setIsKycModalOpen(true);
          setOrderError("One-time BVN or NIN verification is required by PAJ Ramp before creating this order.");
          return;
        }
        throw new Error(errMsg);
      }

      const newOrder = (await orderRes.json()) as OnrampOrder & {
        serverFeeUsdc?: number;
      };
      console.log("Onramp order created");

      const grossUSDC = baseRate ? numAmount / baseRate : 0;
      const fee =
        typeof newOrder?.serverFeeUsdc === "number"
          ? newOrder.serverFeeUsdc
          : typeof newOrder?.fee === "number"
            ? newOrder.fee
            : calculatePlatformFee(grossUSDC);
      const netUSDC = Math.max(0, grossUSDC - fee);
      const finalAmount =
        newOrder?.amount && newOrder.amount > 0
          ? Math.max(0, newOrder.amount - fee)
          : netUSDC;

      // Persist calculations and active transfer instructions across refreshes (30m TTL)
      setOrderPlatformFee(fee);
      setOrderNetUSDC(finalAmount);
      setOrder(newOrder);
      try {
        sessionStorage.setItem(
          ONRAMP_SESSION_KEY,
          JSON.stringify({
            order: newOrder,
            fee,
            netUSDC: finalAmount,
            network,
            savedAt: Date.now(),
          }),
        );
      } catch {
        // Ignore storage errors
      }
      // Do NOT record a phantom incoming USDC transaction here — actual arrival is recorded when PAJ/on-chain settles
      void invalidateTxHistory();
    } catch (err: unknown) {
      console.error("Order creation failed:", err);
      let msg = "Failed to create order. Please try again.";
      if (typeof err === "string") {
        msg = err;
      } else if (err instanceof Error) {
        msg = err.message;
      } else if (typeof err === "object" && err !== null) {
        const obj = err as Record<string, unknown>;
        if (typeof obj.message === "string") {
          msg = obj.message;
        } else if (Array.isArray(obj.message)) {
          msg = obj.message.join(", ");
        } else if (typeof obj.error === "string") {
          msg = obj.error;
        }
      }
      setOrderError(msg);
    } finally {
      creatingOrderRef.current = false;
      setCreatingOrder(false);
    }
  };

  const parsedInputAmount = Number(amountNaira);
  const hasValidInputAmount =
    amountNaira.trim().length > 0 &&
    Number.isFinite(parsedInputAmount) &&
    parsedInputAmount > 0;
  const meetsMinAmount = hasValidInputAmount && parsedInputAmount >= 1000;

  const previewSendNaira = order
    ? `₦${order.fiatAmount.toLocaleString()}`
    : hasValidInputAmount
      ? `₦${parsedInputAmount.toLocaleString()}`
      : "—";

  const previewPlatformFee = order
    ? `${orderPlatformFee.toFixed(2)} USDC`
    : baseRate && meetsMinAmount
      ? `${calculatePlatformFee(parsedInputAmount / baseRate).toFixed(2)} USDC`
      : "—";

  const previewEstimatedUsdc = order
    ? `~${orderNetUSDC.toFixed(2)} USDC`
    : estimatedUSDC
      ? `~${estimatedUSDC} USDC`
      : "—";

  const previewRecipient = order
    ? order.recipient
    : activeRecipientAddress;

  return (
    <AppShell subtitle="Buy USDC with Naira" maxWidth="default">
      {/* PAJ Session Modal */}
      {userEmail && (
        <PajSessionModal
          isOpen={isModalOpen || reauthModalOpen}
          onClose={() => {
            setReauthModalOpen(false);
            handleModalClose();
          }}
          onSuccess={(newToken) => {
            setReauthModalOpen(false);
            setOrderError("");
            handleSessionSuccess(newToken);
          }}
          userEmail={userEmail}
        />
      )}

      <div className="space-y-6">
        <header className="space-y-4">
          <Link
            to="/buy-usdc"
            className="inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Back to Add cash</span>
          </Link>

          <div className="rounded-2xl border border-border bg-brand-bg p-6 sm:p-8 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
            <div className="space-y-2.5">
              <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                NAIRA ON-RAMP
              </p>
              <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-foreground">
                Buy USDC with Naira
              </h1>
              <p className="text-sm text-muted-foreground max-w-xl leading-relaxed">
                Purchase USDC directly from your Naira bank account via instant
                virtual transfer.
              </p>
            </div>

            <div className="shrink-0">
              {rateLoading ? (
                <Skeleton className="h-8 w-36 rounded-full" />
              ) : (
                <div className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs">
                  <span className="text-muted-foreground">Rate</span>
                  <span className="font-mono tabular-nums font-semibold text-foreground">
                    {baseRate ? `$1 = ₦${baseRate.toLocaleString()}` : "Unavailable"}
                  </span>
                </div>
              )}
            </div>
          </div>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Bone White Naira on-ramp form or Order Created details */}
          <div className="lg:col-span-8">
            {!order ? (
              <div className="rounded-2xl border border-border bg-card p-6 space-y-5">
                <form onSubmit={handleBuy} className="space-y-5" noValidate>
                  {/* Destination Network Selector & Recipient Pill */}
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-foreground">
                        Destination network
                      </span>
                      <div className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/60 px-2.5 py-1 text-[11px]">
                        <span className="text-muted-foreground">Wallet:</span>
                        <span className="font-mono font-medium text-foreground">
                          {activeRecipientAddress
                            ? truncateAddress(activeRecipientAddress)
                            : "No wallet found"}
                        </span>
                      </div>
                    </div>

                    <div
                      role="group"
                      aria-label="Destination network"
                      className="grid grid-cols-2 gap-1 rounded-full border border-border bg-muted p-1"
                    >
                      <button
                        type="button"
                        aria-pressed={network === "solana"}
                        disabled={creatingOrder}
                        onClick={() => {
                          setNetwork("solana");
                          setOrderError("");
                        }}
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
                        disabled={creatingOrder}
                        onClick={() => {
                          setNetwork("arc");
                          setOrderError("");
                        }}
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

                  {/* Hero NGN Amount Input + Quick Presets */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <Label
                        htmlFor={amountInputId}
                        className="text-xs font-medium text-foreground"
                      >
                        Amount (NGN)
                      </Label>
                      <span className="text-[11px] text-muted-foreground">
                        Minimum ₦1,000
                      </span>
                    </div>

                    <div className="relative">
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-lg font-mono text-muted-foreground"
                      >
                        ₦
                      </span>
                      <Input
                        id={amountInputId}
                        type="number"
                        inputMode="decimal"
                        min="1000"
                        step="any"
                        placeholder="50000"
                        disabled={creatingOrder}
                        className="h-12 pl-9 pr-16 rounded-xl bg-background border-border text-xl md:text-xl font-mono tabular-nums"
                        value={amountNaira}
                        onChange={(e) => {
                          setAmountNaira(e.target.value);
                          if (orderError) setOrderError("");
                        }}
                      />
                      <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-xs font-mono font-medium text-muted-foreground">
                        NGN
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {NGN_PRESETS.map((preset) => {
                        const isSelected =
                          hasValidInputAmount && parsedInputAmount === preset;
                        return (
                          <button
                            key={preset}
                            type="button"
                            disabled={creatingOrder}
                            onClick={() => {
                              setAmountNaira(String(preset));
                              if (orderError) setOrderError("");
                            }}
                            className={cn(
                              "rounded-full border px-3 py-1 text-xs font-mono tabular-nums font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
                              isSelected
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border bg-background text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                            )}
                          >
                            ₦{preset.toLocaleString()}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {orderError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive dark:text-red-400 leading-relaxed"
                    >
                      {orderError}
                    </div>
                  )}

                  <div className="pt-1">
                    <Button
                      type="submit"
                      className="w-full h-11 rounded-full font-semibold"
                      disabled={creatingOrder}
                    >
                      {creatingOrder ? (
                        <>
                          <Loader2
                            className="mr-2 h-4 w-4 animate-spin"
                            aria-hidden="true"
                          />
                          Creating transfer details...
                        </>
                      ) : (
                        "Generate transfer details"
                      )}
                    </Button>
                  </div>
                </form>
              </div>
            ) : (
              <div className="rounded-2xl border border-border bg-card p-6 space-y-6">
                <div className="flex items-start gap-3.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="space-y-1">
                    <h2 className="font-serif text-2xl font-normal tracking-tight text-foreground">
                      Order created
                    </h2>
                    <p className="text-sm text-muted-foreground leading-relaxed">
                      Transfer the exact NGN amount below from your bank app to
                      complete your deposit.
                    </p>
                  </div>
                </div>

                {/* Virtual Bank Transfer Details */}
                <div className="rounded-xl border border-border bg-muted/40 p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                      Virtual bank transfer details
                    </p>
                    {order.id && (
                      <span className="font-mono text-[11px] text-muted-foreground">
                        ID: {truncateAddress(order.id, 6, 4)}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                    <div className="space-y-1">
                      <p className="text-xs text-muted-foreground">Bank Name</p>
                      <p className="text-sm font-semibold text-foreground">
                        {order.bank}
                      </p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs text-muted-foreground">
                        Account Name
                      </p>
                      <p className="text-sm font-semibold text-foreground">
                        {order.accountName}
                      </p>
                    </div>
                  </div>

                  <div className="border-t border-border pt-4 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <p className="text-xs text-muted-foreground">
                          Account Number
                        </p>
                        <p className="font-mono tabular-nums text-lg font-semibold text-foreground">
                          {order.accountNumber}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="rounded-full gap-1.5"
                        aria-label="Copy account number"
                        onClick={() =>
                          void handleCopy(order.accountNumber, "Account number")
                        }
                      >
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copy</span>
                      </Button>
                    </div>

                    <div className="flex items-center justify-between gap-3 border-t border-border/70 pt-3">
                      <div className="space-y-0.5">
                        <p className="text-xs text-muted-foreground">
                          Exact Amount to Transfer
                        </p>
                        <p className="font-mono tabular-nums text-lg font-semibold text-foreground">
                          ₦{order.fiatAmount.toLocaleString()}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="rounded-full gap-1.5"
                        aria-label="Copy transfer amount"
                        onClick={() =>
                          void handleCopy(
                            String(order.fiatAmount),
                            "Transfer amount",
                          )
                        }
                      >
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copy</span>
                      </Button>
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-border bg-muted/30 px-4 py-3 text-xs text-muted-foreground leading-relaxed">
                  You will receive{" "}
                  <strong className="font-mono tabular-nums text-foreground">
                    ~{orderNetUSDC.toFixed(2)} USDC
                  </strong>{" "}
                  on{" "}
                  <strong className="text-foreground">
                    {network === "arc" ? "Arc Network" : "Solana Network"}
                  </strong>{" "}
                  at{" "}
                  <span className="font-mono text-foreground break-all">
                    {order.recipient}
                  </span>{" "}
                  once the transfer is confirmed.
                </div>

                <div className="flex flex-col sm:flex-row gap-3 pt-1">
                  <Button
                    type="button"
                    className="flex-1 h-11 rounded-full font-semibold"
                    onClick={() => navigate("/home")}
                  >
                    <span>Done</span>
                    <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="flex-1 h-11 rounded-full"
                    onClick={() => {
                      setOrder(null);
                      setOrderError("");
                      try {
                        sessionStorage.removeItem(ONRAMP_SESSION_KEY);
                      } catch {
                        // Ignore storage errors
                      }
                    }}
                  >
                    Start another order
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* Right: Sticky Conversion Summary Rail */}
          <aside className="lg:col-span-4 lg:sticky lg:top-20 rounded-2xl border border-border bg-card p-6 space-y-4">
            <div className="space-y-1">
              <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                PREVIEW
              </p>
              <h2 className="text-base font-semibold tracking-tight text-foreground">
                Conversion summary
              </h2>
            </div>

            <dl className="divide-y divide-border text-xs">
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">You send (NGN)</dt>
                <dd className="font-mono tabular-nums font-medium text-foreground">
                  {previewSendNaira}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Exchange rate</dt>
                <dd className="font-mono tabular-nums font-medium text-foreground">
                  {rateLoading ? (
                    <Skeleton className="h-4 w-24" />
                  ) : baseRate ? (
                    `$1 = ₦${baseRate.toLocaleString()}`
                  ) : (
                    "—"
                  )}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">
                  Platform fee
                  <span className="block text-[10px] text-muted-foreground/80">
                    {(MARKUP_PERCENT * 100).toFixed(0)}%, min $
                    {MIN_PLATFORM_FEE_USDC.toFixed(2)}
                  </span>
                </dt>
                <dd className="font-mono tabular-nums font-medium text-foreground">
                  {previewPlatformFee}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">
                  Estimated USDC received
                </dt>
                <dd className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                  {previewEstimatedUsdc}
                </dd>
              </div>
              <div className="py-2.5 flex items-start justify-between gap-3">
                <dt className="text-muted-foreground">
                  Destination network &amp; wallet
                </dt>
                <dd className="text-right space-y-0.5">
                  <span className="block font-medium text-foreground">
                    {network === "arc" ? "Arc (Native USDC)" : "Solana (SPL USDC)"}
                  </span>
                  <span className="block font-mono text-[11px] text-muted-foreground">
                    {previewRecipient
                      ? truncateAddress(previewRecipient)
                      : "No wallet found"}
                  </span>
                </dd>
              </div>
            </dl>

            <div className="rounded-xl border border-border bg-muted/40 px-3.5 py-2.5 flex items-start gap-2.5 text-[11px] text-muted-foreground leading-relaxed">
              <ShieldCheck
                className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400 mt-0.5"
                aria-hidden="true"
              />
              <p>Powered by PAJ Ramp</p>
            </div>
          </aside>
        </div>

        <PajKycModal
          isOpen={isKycModalOpen}
          onClose={() => setIsKycModalOpen(false)}
          pajToken={kycPajToken ?? sessionToken}
          onSuccess={() => {
            setOrderError("");
            toast.success("Identity verified! Tap Generate transfer details to continue.");
          }}
        />
      </div>
    </AppShell>
  );
};

export default BuyUSDCNaira;
