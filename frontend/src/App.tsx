import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import Index from "./pages/Index";
import NotFound from "./pages/NotFound";
import Home from "./pages/Home";
import Send from "./pages/Send";
import SendWallet from "./pages/SendWallet";
import SendBank from "./pages/SendBank";
import Save from "./pages/Save";
import SaveRegular from "./pages/SaveRegular";
import SaveProtected from "./pages/SaveProtected";
import Invest from "./pages/Invest";
import InvestUSStocks from "./pages/InvestUSStocks";
import InvestStockDetails from "./pages/InvestStockDetails";
import InvestPrivateMarket from "./pages/InvestPrivateMarket";
import InvestPrivateMarketDetails from "./pages/InvestPrivateMarketDetails";
import SendBankAfrica from "./pages/SendBankAfrica";
import BuyUSDC from "./pages/BuyUSDC";
import BuyUSDCNaira from "./pages/BuyUSDCNaira";
import Terms from "./pages/Terms";
import Privacy from "./pages/Privacy";
import Disclaimer from "./pages/Disclaimer";
import About from "./pages/About";
import Referrals from "./pages/Referrals";
import Login from "./pages/Login";
import AIGuide from "./pages/AIGuide";
import ScrollToTop from "@/components/ScrollToTop";
import { usePrivy, useSigners } from "@privy-io/react-auth";
import { Loader2, WifiOff, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useSessionMonitor } from "@/hooks/useSessionMonitor";
import { SessionExpiredModal } from "@/components/SessionExpiredModal";
import { setAuthTokenProvider } from "@/services/apiClient";
import { ThemeProvider } from "next-themes";

const ReferralRedirect = () => {
  const { slug } = useParams();
  const navigate = useNavigate();

  useEffect(() => {
    if (slug) {
      localStorage.setItem("referredByCode", slug);
      localStorage.setItem("autoLogin", "true");
      localStorage.setItem("bypassBeta", "true");
    }
    navigate("/", { replace: true });
  }, [slug, navigate]);

  return null;
};

const queryClient = new QueryClient();

const App = () => {
  const { ready, authenticated, user, getAccessToken } = usePrivy();
  const { addSigners } = useSigners();
  const {
    sessionExpired,
    setSessionExpired,
    lockReason,
    warningSecondsLeft,
    staySignedIn,
    signOutNow,
  } = useSessionMonitor({
    onSessionLocked: () => {
      queryClient.clear();
    },
  });

  // Register Privy access token provider synchronously before child effects fire
  setAuthTokenProvider(ready && authenticated ? getAccessToken : null);

  // Hooks must be at the top, not inside conditionals
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );

  // Auto-provision Privy Signer (Key Quorum) for full in-chat signing
  useEffect(() => {
    if (!authenticated || !user) return;

    const solWallet = user.linkedAccounts?.find(
      (a: any) =>
        (a.type === "wallet" || a.type === "solana") &&
        (a.chainType === "solana" || a.chain_type === "solana" || (a.address && !a.address.startsWith("0x")))
    );

    if (solWallet && (solWallet as any).address) {
      const isAlreadyDelegated = (solWallet as any).delegated === true;
      if (!isAlreadyDelegated) {
        console.log("[PrivySigner] Wallet needs delegation, please click 'Authorize Agent' button.");
      }
    }
  }, [authenticated, user, addSigners]);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    // Capture referral code from URL
    const params = new URLSearchParams(window.location.search);
    const ref = params.get("ref");
    if (ref) {
      localStorage.setItem("referredByCode", ref);
    }

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} storageKey="corre-theme">
      {!ready ? (
        <main className="min-h-screen flex items-center justify-center bg-brand-bg text-foreground px-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 space-y-5 text-center">
            {isOnline ? (
              <img
                src="/corre_logo.png"
                alt="Corre"
                className="h-10 w-10 mx-auto rounded-lg object-contain"
              />
            ) : (
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-border bg-muted text-foreground">
                <WifiOff className="h-5 w-5" aria-hidden="true" />
              </div>
            )}

            <div className="space-y-1.5">
              <h1 className="font-serif text-3xl font-normal tracking-tight text-foreground">
                {isOnline ? "Securing your session" : "You're offline"}
              </h1>
              <p className="text-sm text-muted-foreground leading-relaxed">
                {isOnline
                  ? "Connecting to your Privy wallet and syncing balances. This usually takes just a moment."
                  : "We couldn't reach our authentication service. Your funds remain safe on-chain — check your connection and try again."}
              </p>
            </div>

            <div className="flex flex-col items-center gap-4 pt-1">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                {isOnline ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-foreground" aria-hidden="true" />
                ) : (
                  <span className="inline-block h-2 w-2 rounded-full bg-amber-600 dark:bg-amber-400" aria-hidden="true" />
                )}
                <span>
                  {isOnline
                    ? "Connecting automatically..."
                    : "Waiting for internet connection"}
                </span>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-full px-5 inline-flex items-center gap-1.5"
                onClick={() => window.location.reload()}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Refresh app
              </Button>
            </div>
          </div>
        </main>
      ) : (
        <QueryClientProvider client={queryClient}>
          <TooltipProvider>
            <Toaster />
            <Sonner />
            <BrowserRouter>
              <ScrollToTop />
              <SessionExpiredModal
                open={sessionExpired}
                onOpenChange={setSessionExpired}
                lockReason={lockReason}
                warningSecondsLeft={warningSecondsLeft}
                onStaySignedIn={staySignedIn}
                onSignOutNow={signOutNow}
              />
              <Routes>
                <Route path="/" element={<Index />} />
                <Route path="/login" element={<Login />} />
                <Route path="/home" element={<Home />} />
                <Route path="/send" element={<Send />} />
                <Route path="/send/wallet" element={<SendWallet />} />
                <Route path="/send/bank" element={<SendBank />} />
                <Route path="/save" element={<Save />} />
                <Route path="/save/regular" element={<SaveRegular />} />
                <Route path="/save/protected" element={<SaveProtected />} />
                <Route path="/invest" element={<Invest />} />
                <Route path="/invest/us-stocks" element={<InvestUSStocks />} />
                <Route path="/invest/us-stocks/:mint" element={<InvestStockDetails />} />
                <Route path="/invest/private-market" element={<InvestPrivateMarket />} />
                <Route path="/invest/private-market/:id" element={<InvestPrivateMarketDetails />} />
                <Route path="/send/bank/africa" element={<SendBankAfrica />} />
                <Route path="/buy-usdc" element={<BuyUSDC />} />
                <Route path="/buy-usdc/naira" element={<BuyUSDCNaira />} />
                <Route path="/terms" element={<Terms />} />
                <Route path="/privacy" element={<Privacy />} />
                <Route path="/disclaimer" element={<Disclaimer />} />
                <Route path="/about" element={<About />} />
                <Route path="/referrals" element={<Referrals />} />
                <Route path="/ai-guide" element={<AIGuide />} />
                <Route path="/r/:slug" element={<ReferralRedirect />} />
                {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
                <Route path="*" element={<NotFound />} />
              </Routes>
            </BrowserRouter>
          </TooltipProvider>
        </QueryClientProvider>
      )}
    </ThemeProvider>
  );
};

export default App;