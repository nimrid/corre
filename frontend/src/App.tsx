import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, useNavigate, useParams } from "react-router-dom";
import Index from "./pages/Index";
import ScrollToTop from "@/components/ScrollToTop";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { usePrivy, useSigners } from "@privy-io/react-auth";
import { Suspense, lazy, useEffect } from "react";
import { useSessionMonitor } from "@/hooks/useSessionMonitor";
import { useUserSync } from "@/hooks/useUserSync";
import { SessionExpiredModal } from "@/components/SessionExpiredModal";
import { setAuthTokenProvider } from "@/services/apiClient";
import { ThemeProvider } from "next-themes";

const NotFound = lazy(() => import("./pages/NotFound"));
const Home = lazy(() => import("./pages/Home"));
const Send = lazy(() => import("./pages/Send"));
const SendWallet = lazy(() => import("./pages/SendWallet"));
const SendBank = lazy(() => import("./pages/SendBank"));
const Save = lazy(() => import("./pages/Save"));
const SaveRegular = lazy(() => import("./pages/SaveRegular"));
const SaveProtected = lazy(() => import("./pages/SaveProtected"));
const Invest = lazy(() => import("./pages/Invest"));
const InvestUSStocks = lazy(() => import("./pages/InvestUSStocks"));
const InvestStockDetails = lazy(() => import("./pages/InvestStockDetails"));
const InvestPrivateMarket = lazy(() => import("./pages/InvestPrivateMarket"));
const InvestPrivateMarketDetails = lazy(() => import("./pages/InvestPrivateMarketDetails"));
const SendBankAfrica = lazy(() => import("./pages/SendBankAfrica"));
const BuyUSDC = lazy(() => import("./pages/BuyUSDC"));
const BuyUSDCNaira = lazy(() => import("./pages/BuyUSDCNaira"));
const Terms = lazy(() => import("./pages/Terms"));
const Privacy = lazy(() => import("./pages/Privacy"));
const Disclaimer = lazy(() => import("./pages/Disclaimer"));
const About = lazy(() => import("./pages/About"));
const Referrals = lazy(() => import("./pages/Referrals"));
const Login = lazy(() => import("./pages/Login"));
const AIGuide = lazy(() => import("./pages/AIGuide"));

const RouteFallback = () => (
  <div
    aria-busy="true"
    aria-label="Loading page"
    className="min-h-screen bg-background flex items-center justify-center"
  >
    <div className="h-6 w-6 animate-spin rounded-full border-2 border-border border-t-primary" />
  </div>
);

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
    // Capture referral code from URL
    const params = new URLSearchParams(window.location.search);
    const ref = params.get("ref");
    if (ref) {
      localStorage.setItem("referredByCode", ref);
    }
  }, []);

  // Upsert authenticated user & wallets globally regardless of entry route
  useUserSync();

  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} storageKey="corre-theme">
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <Toaster />
          <Sonner />
          <ErrorBoundary>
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
            <Suspense fallback={<RouteFallback />}>
              <Routes>
                {/* Public routes — render immediately with zero auth blocking */}
                <Route path="/" element={<Index />} />
                <Route path="/login" element={<Login />} />
                <Route path="/terms" element={<Terms />} />
                <Route path="/privacy" element={<Privacy />} />
                <Route path="/disclaimer" element={<Disclaimer />} />
                <Route path="/about" element={<About />} />
                <Route path="/ai-guide" element={<AIGuide />} />
                <Route path="/r/:slug" element={<ReferralRedirect />} />

                {/* Authenticated fintech routes — progressive skeleton & 8s stall fallback */}
                <Route path="/home" element={<ProtectedRoute><Home /></ProtectedRoute>} />
                <Route path="/send" element={<ProtectedRoute><Send /></ProtectedRoute>} />
                <Route path="/send/wallet" element={<ProtectedRoute><SendWallet /></ProtectedRoute>} />
                <Route path="/send/bank" element={<ProtectedRoute><SendBank /></ProtectedRoute>} />
                <Route path="/send/bank/africa" element={<ProtectedRoute><SendBankAfrica /></ProtectedRoute>} />
                <Route path="/save" element={<ProtectedRoute><Save /></ProtectedRoute>} />
                <Route path="/save/regular" element={<ProtectedRoute><SaveRegular /></ProtectedRoute>} />
                <Route path="/save/protected" element={<ProtectedRoute><SaveProtected /></ProtectedRoute>} />
                <Route path="/invest" element={<ProtectedRoute><Invest /></ProtectedRoute>} />
                <Route path="/invest/us-stocks" element={<ProtectedRoute><InvestUSStocks /></ProtectedRoute>} />
                <Route path="/invest/us-stocks/:mint" element={<ProtectedRoute><InvestStockDetails /></ProtectedRoute>} />
                <Route path="/invest/private-market" element={<ProtectedRoute><InvestPrivateMarket /></ProtectedRoute>} />
                <Route path="/invest/private-market/:id" element={<ProtectedRoute><InvestPrivateMarketDetails /></ProtectedRoute>} />
                <Route path="/buy-usdc" element={<ProtectedRoute><BuyUSDC /></ProtectedRoute>} />
                <Route path="/buy-usdc/naira" element={<ProtectedRoute><BuyUSDCNaira /></ProtectedRoute>} />
                <Route path="/referrals" element={<ProtectedRoute><Referrals /></ProtectedRoute>} />

                {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
            </BrowserRouter>
          </ErrorBoundary>
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
};

export default App;
