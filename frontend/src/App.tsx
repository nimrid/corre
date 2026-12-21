import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, useNavigate, useParams } from "react-router-dom";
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
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { usePrivy, useSigners } from "@privy-io/react-auth";
import { useEffect } from "react";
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
            </BrowserRouter>
          </ErrorBoundary>
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
};

export default App;
