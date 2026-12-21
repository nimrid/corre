import Navigation from "@/components/Navigation";
import Hero from "@/components/Hero";
import LandingYieldEstimator from "@/components/LandingYieldEstimator";
import LandingStocksShowcase from "@/components/LandingStocksShowcase";
import Features from "@/components/Features";
import Footer from "@/components/Footer";
import { usePrivy } from "@privy-io/react-auth";
import { useLocation, useNavigate } from "react-router-dom";
import { useEffect } from "react";

const Index = () => {
  const { ready, authenticated } = usePrivy();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (ready && authenticated) {
      let destination = "/home";
      try {
        const returnTo = sessionStorage.getItem("corre_return_to");
        if (returnTo) {
          sessionStorage.removeItem("corre_return_to");
          if (
            returnTo.startsWith("/") &&
            !returnTo.startsWith("//") &&
            returnTo !== "/" &&
            !returnTo.startsWith("/login")
          ) {
            destination = returnTo;
          }
        }
      } catch {
        // Ignore storage errors in private browsing
      }
      navigate(destination, { replace: true });
    }
  }, [ready, authenticated, navigate]);

  useEffect(() => {
    if (ready && authenticated) return;
    if (!location.hash) return;
    const rafId = requestAnimationFrame(() => {
      const el = document.getElementById(location.hash.slice(1));
      if (el) {
        el.scrollIntoView({ behavior: "smooth" });
      }
    });
    return () => cancelAnimationFrame(rafId);
  }, [location.hash, ready, authenticated]);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <Navigation />
      <main>
        <Hero />
        <LandingYieldEstimator />
        <LandingStocksShowcase />
        <Features />
      </main>
      <Footer />
    </div>
  );
};

export default Index;
