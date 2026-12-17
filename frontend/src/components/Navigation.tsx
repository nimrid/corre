import { useEffect, useState, type MouseEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { usePrivy, useSigners } from "@privy-io/react-auth";
import { useTheme } from "next-themes";
import { Menu, Moon, Sun, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const Navigation = () => {
  const [isOpen, setIsOpen] = useState(false);
  const { pathname } = useLocation();
  const { ready, authenticated, login, logout, user } = usePrivy();
  const { addSigners } = useSigners();
  const { theme, resolvedTheme, setTheme } = useTheme();
  const [authorizing, setAuthorizing] = useState(false);

  useEffect(() => {
    if (ready && !authenticated) {
      if (localStorage.getItem("autoLogin") === "true") {
        localStorage.removeItem("autoLogin");
        login();
      }
    }
  }, [ready, authenticated, login]);

  const solWallet = user?.linkedAccounts?.find(
    (a: any) =>
      (a.type === "wallet" || a.type === "solana") &&
      (a.chainType === "solana" || a.chain_type === "solana" || (a.address && !a.address.startsWith("0x"))) &&
      a.walletClientType === "privy"
  );
  const needsDelegation = solWallet && !(solWallet as any).delegated;

  const handleAuthorize = async () => {
    if (authorizing) return;
    if (!solWallet) {
      toast.error("No Solana wallet found.");
      return;
    }
    if (typeof addSigners !== "function") {
      toast.error("Your Privy SDK does not support addSigners.");
      return;
    }

    setAuthorizing(true);
    try {
      console.log("Authorizing agent with signer ID:", import.meta.env.VITE_PRIVY_SIGNER_ID);
      await addSigners({
        address: (solWallet as any).address,
        signers: [{ signerId: import.meta.env.VITE_PRIVY_SIGNER_ID as string }],
      });
      toast.success("Agent Authorized", {
        description: "You can now send transactions in chat.",
      });
    } catch (err: any) {
      console.error("Failed to authorize agent:", err);
      toast.error("Authorization Failed", {
        description: err?.message || JSON.stringify(err),
      });
    } finally {
      setAuthorizing(false);
    }
  };

  const handleSectionAnchor = (
    e: MouseEvent<HTMLAnchorElement>,
    sectionId: string,
  ) => {
    setIsOpen(false);
    if (pathname === "/") {
      const target = document.getElementById(sectionId);
      if (target) {
        e.preventDefault();
        target.scrollIntoView({ behavior: "smooth" });
      }
    }
  };

  const isDark = (resolvedTheme ?? theme) === "dark";
  const toggleTheme = () => {
    setTheme(isDark ? "light" : "dark");
  };
  const themeToggleLabel = isDark
    ? "Switch to light mode"
    : "Switch to dark mode";

  const themeToggleButton = (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={themeToggleLabel}
      title={themeToggleLabel}
      className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {isDark ? (
        <Sun className="h-3.5 w-3.5" />
      ) : (
        <Moon className="h-3.5 w-3.5" />
      )}
    </button>
  );

  return (
    <header className="fixed top-0 left-0 right-0 z-50 bg-background/90 backdrop-blur-md border-b border-border">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <Link
          to="/"
          onClick={() => setIsOpen(false)}
          className="flex items-center gap-2.5 shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <img
            src="/corre_logo.png"
            alt="Corre"
            className="w-7 h-7 rounded-md object-contain"
          />
          <span className="font-serif text-xl font-normal tracking-tight text-foreground leading-none">
            Corre
          </span>
          <span className="text-[10px] font-medium uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/25 leading-none">
            Beta
          </span>
        </Link>

        {/* Desktop Links */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-6"
        >
          <Link
            to="/#yield-estimator"
            onClick={(e) => handleSectionAnchor(e, "yield-estimator")}
            className="text-sm text-muted-foreground hover:text-foreground transition-colors rounded-md px-1.5 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Yields
          </Link>
          <Link
            to="/#stocks"
            onClick={(e) => handleSectionAnchor(e, "stocks")}
            className="text-sm text-muted-foreground hover:text-foreground transition-colors rounded-md px-1.5 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            US Stocks
          </Link>
          <Link
            to="/ai-guide"
            className={cn(
              "text-sm transition-colors rounded-md px-1.5 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              pathname === "/ai-guide"
                ? "text-foreground font-medium"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            AI Agents
          </Link>
          <Link
            to="/about"
            className={cn(
              "text-sm transition-colors rounded-md px-1.5 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              pathname === "/about"
                ? "text-foreground font-medium"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            About
          </Link>
        </nav>

        {/* Desktop Actions */}
        <div className="hidden md:flex items-center gap-2.5 shrink-0">
          {themeToggleButton}

          {ready && authenticated ? (
            <>
              {needsDelegation && (
                <Button
                  type="button"
                  onClick={handleAuthorize}
                  disabled={authorizing}
                  variant="destructive"
                  size="sm"
                  className="rounded-full h-8 px-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {authorizing ? "Authorizing..." : "Authorize Agent"}
                </Button>
              )}
              <Link
                to="/home"
                className="inline-flex items-center justify-center h-8 px-3 rounded-full text-xs font-medium text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Dashboard
              </Link>
              <Link
                to="/referrals"
                className="inline-flex items-center justify-center h-8 px-3 rounded-full text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Invite friends
              </Link>
              <button
                type="button"
                onClick={() => logout()}
                className="inline-flex items-center justify-center h-8 px-3.5 rounded-full border border-border bg-card text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Log out
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => login()}
              className="inline-flex items-center justify-center h-8 px-4 rounded-full bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Log in
            </button>
          )}
        </div>

        {/* Mobile Controls */}
        <div className="flex items-center gap-2 md:hidden shrink-0">
          {themeToggleButton}
          <button
            type="button"
            onClick={() => setIsOpen(!isOpen)}
            aria-label={isOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={isOpen}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-border bg-card text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {isOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {isOpen && (
        <div className="md:hidden border-t border-border bg-background/95 backdrop-blur-md">
          <div className="max-w-6xl mx-auto px-4 py-5 space-y-4">
            <nav aria-label="Mobile navigation" className="flex flex-col space-y-1">
              <Link
                to="/#yield-estimator"
                onClick={(e) => handleSectionAnchor(e, "yield-estimator")}
                className="rounded-xl px-3 py-2.5 text-sm text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Yields
              </Link>
              <Link
                to="/#stocks"
                onClick={(e) => handleSectionAnchor(e, "stocks")}
                className="rounded-xl px-3 py-2.5 text-sm text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                US Stocks
              </Link>
              <Link
                to="/ai-guide"
                onClick={() => setIsOpen(false)}
                className={cn(
                  "rounded-xl px-3 py-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  pathname === "/ai-guide"
                    ? "bg-card border border-border text-foreground font-medium"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/60",
                )}
              >
                AI Agents
              </Link>
              <Link
                to="/about"
                onClick={() => setIsOpen(false)}
                className={cn(
                  "rounded-xl px-3 py-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  pathname === "/about"
                    ? "bg-card border border-border text-foreground font-medium"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/60",
                )}
              >
                About
              </Link>
            </nav>

            <div className="border-t border-border pt-4 flex flex-col gap-2">
              {ready && authenticated ? (
                <>
                  {needsDelegation && (
                    <Button
                      type="button"
                      onClick={() => {
                        setIsOpen(false);
                        void handleAuthorize();
                      }}
                      disabled={authorizing}
                      variant="destructive"
                      className="w-full rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {authorizing ? "Authorizing..." : "Authorize Agent"}
                    </Button>
                  )}
                  <Link
                    to="/home"
                    onClick={() => setIsOpen(false)}
                    className="inline-flex items-center justify-center h-10 px-4 rounded-full bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Dashboard
                  </Link>
                  <Link
                    to="/referrals"
                    onClick={() => setIsOpen(false)}
                    className="inline-flex items-center justify-center h-10 px-4 rounded-full border border-border bg-card text-sm font-medium text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Invite friends
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      void logout();
                    }}
                    className="inline-flex items-center justify-center h-10 px-4 rounded-full border border-border bg-background text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Log out
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    login();
                  }}
                  className="inline-flex items-center justify-center h-10 px-4 rounded-full bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Log in
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </header>
  );
};

export default Navigation;
