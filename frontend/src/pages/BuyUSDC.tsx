import { useState } from "react";
import { Link } from "react-router-dom";
import { usePrivy, useWallets as useEvmWallets, useFiatOnramp } from "@privy-io/react-auth";
import { useWallets as useSolanaWallets } from "@privy-io/react-auth/solana";
import { toast } from "sonner";
import { QRCodeSVG } from "qrcode.react";
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  CreditCard,
  Globe,
  Landmark,
  Loader2,
  QrCode,
  ShieldCheck,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

const BuyUSDC = () => {
  const { user } = usePrivy();
  const { wallets: evmWallets } = useEvmWallets();
  const { wallets: solanaWalletsList } = useSolanaWallets();
  const { fund } = useFiatOnramp();

  const [isOnramping, setIsOnramping] = useState(false);
  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [receiveNetwork, setReceiveNetwork] = useState<"solana" | "arc">("solana");

  // Resolve Solana & Arc Wallets
  const linkedWallets = (user?.linkedAccounts ?? []).filter(
    (a): a is typeof a & { address?: string; chainType?: string; chain?: string } =>
      (a as { type?: string }).type === "wallet" || (a as { type?: string }).type === "smart_wallet",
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
    : evmWallets.filter((w) => (w as { walletClientType?: string }).walletClientType === "solana");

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

  const activeAddress = primarySolanaAddress;

  const handleGlobalOnramp = async () => {
    const destinationAddress = activeAddress;
    if (!destinationAddress) {
      toast.error("Solana Wallet Not Found", {
        description: "Please log in with a valid Solana wallet to perform fiat onramping.",
      });
      return;
    }

    setIsOnramping(true);
    setCardModalOpen(false);

    try {
      const result = await fund({
        source: {
          defaultAsset: "usd",
        },
        destination: {
          asset: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
          chain: "solana:mainnet",
          address: destinationAddress,
        },
        environment: import.meta.env.MODE === "production" ? "production" : "sandbox",
        defaultAmount: "50",
      });

      if (result?.status === "confirmed") {
        toast.success("Purchase Confirmed!", {
          description: "Your USDC purchase has been successfully processed and delivered to your wallet.",
        });
      } else if (result?.status === "submitted") {
        toast.success("Purchase Submitted", {
          description: "Your transaction has been submitted and is currently being processed by the payment provider.",
        });
      }
    } catch (error: unknown) {
      console.error("Fiat onramp error:", error);
      const errObj = error as { message?: string } | undefined;
      const message = errObj?.message || (error instanceof Error ? error.message : String(error));
      const isUserClosed =
        message.toLowerCase().includes("user closed") || message.toLowerCase().includes("closed flow");

      if (!isUserClosed) {
        if (
          message.toLowerCase().includes("timed out") ||
          message.toLowerCase().includes("stripe") ||
          message.toLowerCase().includes("403") ||
          message.toLowerCase().includes("init failed")
        ) {
          toast.error("Onramp Provider Init Error", {
            description:
              "Stripe/Privy onramp failed to load. Please disable ad blockers (uBlock/Brave) or verify card onramp settings in your Privy Dashboard.",
          });
        } else {
          toast.error("Onramp Failed", {
            description: message || "Unable to complete fiat onramp. Please try again or choose another payment method.",
          });
        }
      }
    } finally {
      setIsOnramping(false);
    }
  };

  const handleCopy = (addr?: string) => {
    const target = addr || primarySolanaAddress;
    if (!target) return;
    navigator.clipboard.writeText(target);
    toast.success("Address copied", {
      description: "Wallet address copied to clipboard",
    });
  };

  const selectedReceiveAddress =
    receiveNetwork === "solana" ? primarySolanaAddress : primaryArcAddress;

  return (
    <AppShell subtitle="Add cash" maxWidth="default">
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-3">
          <Link
            to="/home"
            className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </Link>
        </div>

        {/* Warm Editorial Header Band */}
        <header className="rounded-2xl border border-border bg-brand-bg p-6 sm:p-8 space-y-3">
          <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
            ADD CASH
          </p>
          <div className="space-y-2">
            <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-foreground">
              Buy USDC
            </h1>
            <p className="text-sm text-muted-foreground max-w-2xl leading-relaxed">
              Choose how you want to purchase USDC. Select your preferred payment method below to fund your wallet with USDC.
            </p>
          </div>
        </header>

        {/* Funding Methods Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {/* Option 1: Global Card Onramp */}
          <Dialog open={cardModalOpen} onOpenChange={setCardModalOpen}>
            <DialogTrigger asChild>
              <button
                type="button"
                className="group text-left rounded-2xl border border-border bg-card p-6 hover:border-foreground/25 transition-colors flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="space-y-4">
                  <div className="w-10 h-10 rounded-xl border border-border bg-muted text-foreground flex items-center justify-center">
                    <Globe className="w-5 h-5" />
                  </div>
                  <div className="space-y-1.5">
                    <h2 className="text-base font-semibold tracking-tight text-foreground">
                      Buy with Card (Global)
                    </h2>
                    <p className="text-sm text-muted-foreground leading-relaxed">
                      Buy USDC globally using Card, Apple Pay, or Google Pay in USD, EUR, GBP &amp; 45+ currencies.
                    </p>
                  </div>
                </div>

                <div className="mt-6 pt-4 border-t border-border space-y-3">
                  <div className="flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
                    <span className="px-2 py-0.5 rounded-md border border-border bg-muted font-medium">
                      Cards
                    </span>
                    <span className="px-2 py-0.5 rounded-md border border-border bg-muted font-medium">
                      Apple Pay
                    </span>
                    <span className="px-2 py-0.5 rounded-md border border-border bg-muted font-medium">
                      Google Pay
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs font-medium text-foreground">
                    <span>Buy Globally</span>
                    <ArrowRight className="w-4 h-4 text-muted-foreground group-hover:text-foreground group-hover:translate-x-0.5 transition-transform" />
                  </div>
                </div>
              </button>
            </DialogTrigger>

            <DialogContent className="sm:max-w-md bg-card border-border rounded-2xl">
              <DialogHeader>
                <DialogTitle className="font-serif text-2xl font-normal tracking-tight text-foreground">
                  Global Fiat Onramp
                </DialogTitle>
                <DialogDescription className="text-sm text-muted-foreground">
                  Instant purchase via Stripe, MoonPay, Coinbase &amp; Meld
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 pt-2">
                <div className="rounded-xl border border-border bg-muted/50 p-4 space-y-2">
                  <span className="text-[11px] font-medium uppercase tracking-[0.1em] text-muted-foreground block">
                    Destination Wallet (Solana)
                  </span>
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background p-3">
                    <span className="font-mono text-xs truncate max-w-[230px] text-foreground">
                      {primarySolanaAddress || "No wallet connected"}
                    </span>
                    {primarySolanaAddress && (
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-md border border-border bg-muted text-muted-foreground shrink-0">
                        Solana
                      </span>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-border bg-muted/40 p-3.5 text-xs text-muted-foreground space-y-1.5">
                  <div className="flex items-center gap-1.5 font-medium text-foreground">
                    <ShieldCheck className="w-4 h-4 text-muted-foreground" />
                    <span>Supported Fiat Currencies</span>
                  </div>
                  <p className="leading-relaxed">
                    USD, EUR, GBP, CAD, AUD, JPY, MXN, BRL, ZAR, NGN &amp; 40+ more fiat currencies processed automatically by region.
                  </p>
                </div>

                <Button
                  type="button"
                  onClick={handleGlobalOnramp}
                  disabled={isOnramping || !activeAddress}
                  className="w-full h-11 rounded-full font-medium flex items-center justify-center gap-2"
                >
                  {isOnramping ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Launching Onramp...</span>
                    </>
                  ) : (
                    <>
                      <CreditCard className="w-4 h-4" />
                      <span>Buy USDC via Card</span>
                    </>
                  )}
                </Button>
              </div>
            </DialogContent>
          </Dialog>

          {/* Option 2: African Bank Transfer (Naira PAJ Ramp) */}
          <Link
            to="/buy-usdc/naira"
            className="group rounded-2xl border border-border bg-card p-6 hover:border-foreground/25 transition-colors flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="space-y-4">
              <div className="w-10 h-10 rounded-xl border border-border bg-muted text-foreground flex items-center justify-center">
                <Landmark className="w-5 h-5" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-base font-semibold tracking-tight text-foreground">
                  Buy with Naira
                </h2>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Purchase USDC directly using your local Naira bank account.
                </p>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-border space-y-3">
              <div className="flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
                <span className="px-2 py-0.5 rounded-md border border-border bg-muted font-medium">
                  Bank Transfer
                </span>
                <span className="px-2 py-0.5 rounded-md border border-border bg-muted font-medium">
                  Naira (NGN)
                </span>
                <span className="px-2 py-0.5 rounded-md border border-border bg-muted font-medium">
                  Solana &amp; Arc
                </span>
                <span className="px-2 py-0.5 rounded-md border border-border bg-muted font-medium">
                  PAJ Ramp
                </span>
              </div>
              <div className="flex items-center justify-between text-xs font-medium text-foreground">
                <span>Transfer NGN</span>
                <ArrowRight className="w-4 h-4 text-muted-foreground group-hover:text-foreground group-hover:translate-x-0.5 transition-transform" />
              </div>
            </div>
          </Link>

          {/* Option 3: Receive Stablecoin (QR Code & Address) */}
          <Dialog>
            <DialogTrigger asChild>
              <button
                type="button"
                className="group text-left rounded-2xl border border-border bg-card p-6 hover:border-foreground/25 transition-colors flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="space-y-4">
                  <div className="w-10 h-10 rounded-xl border border-border bg-muted text-foreground flex items-center justify-center">
                    <QrCode className="w-5 h-5" />
                  </div>
                  <div className="space-y-1.5">
                    <h2 className="text-base font-semibold tracking-tight text-foreground">
                      Receive Stablecoin
                    </h2>
                    <p className="text-sm text-muted-foreground leading-relaxed">
                      Send USDC directly to your Solana wallet.
                    </p>
                  </div>
                </div>

                <div className="mt-6 pt-4 border-t border-border space-y-3">
                  <div className="flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
                    <span className="px-2 py-0.5 rounded-md border border-border bg-muted font-medium">
                      Solana &amp; Arc QR
                    </span>
                    <span className="px-2 py-0.5 rounded-md border border-border bg-muted font-medium">
                      Deposit Address
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs font-medium text-foreground">
                    <span>Show QR &amp; Address</span>
                    <ArrowRight className="w-4 h-4 text-muted-foreground group-hover:text-foreground group-hover:translate-x-0.5 transition-transform" />
                  </div>
                </div>
              </button>
            </DialogTrigger>

            <DialogContent className="sm:max-w-md bg-card border-border rounded-2xl">
              <DialogHeader>
                <DialogTitle className="font-serif text-2xl font-normal tracking-tight text-foreground">
                  Receive Stablecoin
                </DialogTitle>
                <DialogDescription className="text-sm text-muted-foreground">
                  Scan or copy your wallet address below to receive USDC.
                </DialogDescription>
              </DialogHeader>

              {/* Segmented Network Selector */}
              <div
                role="group"
                aria-label="Select network"
                className="grid grid-cols-2 gap-1.5 p-1 bg-muted rounded-xl border border-border mt-2"
              >
                <button
                  type="button"
                  aria-pressed={receiveNetwork === "solana"}
                  onClick={() => setReceiveNetwork("solana")}
                  className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    receiveNetwork === "solana"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <span>Solana</span>
                </button>
                <button
                  type="button"
                  aria-pressed={receiveNetwork === "arc"}
                  onClick={() => setReceiveNetwork("arc")}
                  className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    receiveNetwork === "arc"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <span>Arc (Layer-1)</span>
                </button>
              </div>

              <div className="flex flex-col items-center justify-center space-y-5 py-4">
                {selectedReceiveAddress ? (
                  <>
                    <div className="bg-white p-4 rounded-xl border border-border">
                      <QRCodeSVG value={selectedReceiveAddress} size={200} />
                    </div>
                    <div className="text-center space-y-2 w-full">
                      <p className="text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">
                        {receiveNetwork === "solana"
                          ? "Solana Wallet Address"
                          : "Arc Wallet Address (EVM)"}
                      </p>
                      <div className="flex items-center justify-between gap-2 bg-muted/50 p-3 rounded-xl w-full border border-border">
                        <code className="text-xs sm:text-sm break-all text-left flex-1 font-mono text-foreground">
                          {selectedReceiveAddress}
                        </code>
                        <button
                          type="button"
                          onClick={() => handleCopy(selectedReceiveAddress)}
                          aria-label="Copy wallet address"
                          title="Copy address"
                          className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <p className="text-center text-sm text-muted-foreground py-6">
                    {receiveNetwork === "solana"
                      ? "No Solana wallet connected."
                      : "No Arc wallet connected."}
                  </p>
                )}
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </div>
    </AppShell>
  );
};

export default BuyUSDC;
