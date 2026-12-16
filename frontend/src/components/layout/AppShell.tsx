import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Link, useLocation } from "react-router-dom";
import {
  usePrivy,
  useSigners,
  useWallets as useEvmWallets,
} from "@privy-io/react-auth";
import { useWallets as useSolanaWallets } from "@privy-io/react-auth/solana";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import {
  ArrowUpRight,
  ExternalLink,
  Gift,
  Home,
  LogOut,
  Moon,
  PiggyBank,
  Sparkles,
  Sun,
  TrendingUp,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  usePortfolioBalances,
  type WalletBalanceInput,
} from "@/hooks/usePortfolioBalances";
import { WalletsDrawer } from "@/components/layout/WalletsDrawer";
import { cn } from "@/lib/utils";

const TELEGRAM_COMMUNITY_URL = "https://t.me/+_ExsYWddoeNmZTA0";

export type AppShellMaxWidth = "default" | "narrow" | "wide";

export interface AppShellProps {
  children: ReactNode;
  title?: string;
  subtitle?: string;
  maxWidth?: AppShellMaxWidth;
}

export interface AppShellContextValue {
  openWallets: () => void;
}

const AppShellContext = createContext<AppShellContextValue>({
  openWallets: () => {},
});

export function useAppShell(): AppShellContextValue {
  return useContext(AppShellContext);
}

interface NavItem {
  to: string;
  label: string;
  mobileLabel: string;
  icon: LucideIcon;
  isActive: (pathname: string) => boolean;
}

const NAV_ITEMS: NavItem[] = [
  {
    to: "/home",
    label: "Home",
    mobileLabel: "Home",
    icon: Home,
    isActive: (pathname) => pathname === "/home" || pathname === "/home/",
  },
  {
    to: "/invest",
    label: "Invest",
    mobileLabel: "Invest",
    icon: TrendingUp,
    isActive: (pathname) =>
      pathname === "/invest" || pathname.startsWith("/invest/"),
  },
  {
    to: "/save",
    label: "Save & Earn",
    mobileLabel: "Save",
    icon: PiggyBank,
    isActive: (pathname) =>
      pathname === "/save" || pathname.startsWith("/save/"),
  },
  {
    to: "/send",
    label: "Send & Cash Out",
    mobileLabel: "Send",
    icon: ArrowUpRight,
    isActive: (pathname) =>
      pathname === "/send" ||
      pathname.startsWith("/send/") ||
      pathname === "/buy-usdc" ||
      pathname.startsWith("/buy-usdc/"),
  },
  {
    to: "/ai-guide",
    label: "AI Autopilot",
    mobileLabel: "AI",
    icon: Sparkles,
    isActive: (pathname) =>
      pathname === "/ai-guide" || pathname.startsWith("/ai-guide/"),
  },
];

const MAX_WIDTH_CLASSES: Record<AppShellMaxWidth, string> = {
  default: "max-w-6xl",
  narrow: "max-w-3xl",
  wide: "max-w-7xl",
};

interface PrivyLinkedAccountLike {
  type?: string;
  chainType?: string;
  chain_type?: string;
  chain?: string;
  address?: string;
  walletClientType?: string;
  delegated?: boolean;
}

interface PrivyWalletLike {
  type?: string;
  address?: string;
  walletClientType?: string;
  standardWallet?: {
    name?: string;
  };
}

function getUserIdentity(user: ReturnType<typeof usePrivy>["user"]): {
  displayName: string;
  email?: string;
  initials: string;
} {
  const email = user?.email?.address ?? user?.google?.email ?? undefined;
  const rawName =
    user?.google?.name ??
    user?.twitter?.name ??
    user?.farcaster?.displayName ??
    undefined;

  const displayName =
    rawName?.trim() || (email ? email.split("@")[0] : "Corre Member");

  const parts = displayName.split(/\s+/).filter(Boolean);
  let initials = "CO";
  if (parts.length >= 2) {
    initials = `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  } else if (parts.length === 1 && parts[0].length > 0) {
    initials = parts[0].slice(0, 2).toUpperCase();
  }

  return { displayName, email, initials };
}

function getSolanaWalletLabel(wallet: PrivyWalletLike): string {
  const standardName = wallet.standardWallet?.name;
  if (standardName) {
    return standardName.toLowerCase().includes("privy")
      ? "Embedded"
      : standardName;
  }
  if (!wallet.walletClientType || wallet.walletClientType === "privy") {
    return "Embedded";
  }
  return String(wallet.walletClientType);
}

export function AppShell({
  children,
  title,
  subtitle,
  maxWidth = "default",
}: AppShellProps) {
  const { pathname } = useLocation();
  const { ready, authenticated, login, logout, user } = usePrivy();
  const { addSigners } = useSigners();
  const { wallets: evmWallets } = useEvmWallets();
  const { wallets: solanaWalletsList } = useSolanaWallets();
  const { theme, resolvedTheme, setTheme } = useTheme();

  const [walletsOpen, setWalletsOpen] = useState(false);
  const [authorizing, setAuthorizing] = useState(false);

  // Preserve referral autoLogin behavior without redirecting signed-out visitors
  useEffect(() => {
    if (ready && !authenticated) {
      if (localStorage.getItem("autoLogin") === "true") {
        localStorage.removeItem("autoLogin");
        login();
      }
    }
  }, [ready, authenticated, login]);

  const solWallet = useMemo<PrivyLinkedAccountLike | undefined>(() => {
    const accounts = (user?.linkedAccounts ?? []) as PrivyLinkedAccountLike[];
    return accounts.find(
      (a) =>
        (a.type === "wallet" || a.type === "solana") &&
        (a.chainType === "solana" ||
          a.chain_type === "solana" ||
          (Boolean(a.address) && !a.address?.startsWith("0x"))) &&
        a.walletClientType === "privy",
    );
  }, [user?.linkedAccounts]);

  const needsDelegation = Boolean(solWallet && !solWallet.delegated);
  const isAiReady = Boolean(solWallet && solWallet.delegated);

  const handleAuthorize = useCallback(async () => {
    if (authorizing) return;
    if (!solWallet?.address) {
      toast.error("No Solana wallet found.");
      return;
    }
    if (typeof addSigners !== "function") {
      toast.error("Your Privy SDK does not support addSigners.");
      return;
    }
    const signerId = (import.meta.env.VITE_PRIVY_SIGNER_ID as string | undefined)?.trim();
    if (!signerId) {
      toast.error("Authorization unavailable", {
        description: "Privy signer configuration is missing.",
      });
      return;
    }

    setAuthorizing(true);
    try {
      await addSigners({
        address: solWallet.address,
        signers: [{ signerId }],
      });
      toast.success("AI authorized", {
        description: "Corre AI can now run approved transactions in chat.",
      });
    } catch (err: unknown) {
      console.error("Failed to authorize agent:", err);
      const message =
        err instanceof Error ? err.message : "Please try again.";
      toast.error("Authorization failed", {
        description: message,
      });
    } finally {
      setAuthorizing(false);
    }
  }, [authorizing, solWallet, addSigners]);

  const { solanaWalletInputs, arcWalletInputs, primarySolanaAddress } =
    useMemo(() => {
      if (!authenticated || !user) {
        return {
          solanaWalletInputs: [] as WalletBalanceInput[],
          arcWalletInputs: [] as WalletBalanceInput[],
          primarySolanaAddress: undefined as string | undefined,
        };
      }

      const linkedAccounts = (user.linkedAccounts ?? []) as PrivyLinkedAccountLike[];
      const linkedWallets = linkedAccounts.filter(
        (a) =>
          a.type === "wallet" ||
          a.type === "smart_wallet" ||
          a.type === "solana",
      );

      const linkedSolana = linkedWallets.filter(
        (a) =>
          a.chainType === "solana" ||
          a.chain_type === "solana" ||
          a.chain === "solana" ||
          (typeof a.address === "string" &&
            a.address.length > 0 &&
            !a.address.startsWith("0x")),
      );

      const linkedEvm = linkedWallets.filter(
        (a) =>
          a.chainType === "ethereum" ||
          a.chain_type === "ethereum" ||
          a.chain === "ethereum" ||
          (typeof a.address === "string" && a.address.startsWith("0x")),
      );

      const evmWalletList = evmWallets as unknown as PrivyWalletLike[];
      const solanaConnectedList = solanaWalletsList as unknown as PrivyWalletLike[];

      const activeSolana =
        solanaConnectedList.length > 0
          ? solanaConnectedList
          : evmWalletList.filter((w) => w.walletClientType === "solana");

      const activeArc = evmWalletList.filter(
        (w) =>
          w.type === "ethereum" ||
          w.walletClientType === "ethereum" ||
          w.walletClientType === "privy" ||
          (typeof w.address === "string" && w.address.startsWith("0x")),
      );

      const solInputs: WalletBalanceInput[] = [
        ...activeSolana.map((w) => ({
          address: w.address,
          label: getSolanaWalletLabel(w),
          isLinked: false,
        })),
        ...linkedSolana.map((a) => ({
          address: a.address,
          label: a.walletClientType === "privy" ? "Embedded" : "Linked",
          isLinked: a.walletClientType !== "privy",
        })),
      ];

      if (
        solInputs.length === 0 &&
        user.wallet?.address &&
        !user.wallet.address.startsWith("0x")
      ) {
        solInputs.push({
          address: user.wallet.address,
          label: "Embedded",
          isLinked: false,
        });
      }

      const arcInputs: WalletBalanceInput[] = [
        ...activeArc.map((w) => ({
          address: w.address,
          label:
            !w.walletClientType || w.walletClientType === "privy"
              ? "Embedded"
              : String(w.walletClientType),
          isLinked: false,
        })),
        ...linkedEvm.map((a) => ({
          address: a.address,
          label: a.walletClientType === "privy" ? "Embedded" : "Linked",
          isLinked: a.walletClientType !== "privy",
        })),
      ];

      if (
        arcInputs.length === 0 &&
        user.wallet?.address &&
        user.wallet.address.startsWith("0x")
      ) {
        arcInputs.push({
          address: user.wallet.address,
          label: "Embedded",
          isLinked: false,
        });
      }

      const primarySol =
        activeSolana[0]?.address ??
        linkedSolana[0]?.address ??
        (user.wallet?.address && !user.wallet.address.startsWith("0x")
          ? user.wallet.address
          : undefined);

      return {
        solanaWalletInputs: solInputs,
        arcWalletInputs: arcInputs,
        primarySolanaAddress: primarySol,
      };
    }, [authenticated, user, solanaWalletsList, evmWallets]);

  const portfolio = usePortfolioBalances({
    privyUserId: authenticated ? user?.id : undefined,
    solanaWallets: solanaWalletInputs,
    arcWallets: arcWalletInputs,
    primarySolanaAddress,
  });

  const openWallets = useCallback(() => {
    setWalletsOpen(true);
  }, []);

  const contextValue = useMemo<AppShellContextValue>(
    () => ({ openWallets }),
    [openWallets],
  );

  const isDark = (resolvedTheme ?? theme) === "dark";
  const toggleTheme = useCallback(() => {
    setTheme(isDark ? "light" : "dark");
  }, [isDark, setTheme]);

  const { displayName, email, initials } = useMemo(
    () => getUserIdentity(user),
    [user],
  );

  const isReferralsActive =
    pathname === "/referrals" || pathname.startsWith("/referrals/");

  return (
    <AppShellContext.Provider value={contextValue}>
      <div className="min-h-screen bg-background text-foreground">
        {/* Desktop Left Sidebar */}
        <aside className="hidden md:flex md:flex-col md:w-60 md:fixed md:inset-y-0 z-40 bg-background border-r border-border">
          {/* Brand Header */}
          <div className="h-14 px-5 flex items-center border-b border-border shrink-0">
            <Link
              to="/home"
              className="flex items-center gap-2.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <img
                src="/corre_logo.png"
                alt="Corre"
                className="h-7 w-7 rounded-md object-contain"
              />
              <span className="font-serif text-2xl font-normal tracking-tight text-foreground leading-none">
                Corre
              </span>
              <span className="text-[10px] font-medium uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground border border-border leading-none">
                Beta
              </span>
            </Link>
          </div>

          {/* Primary Navigation */}
          <nav
            aria-label="Main navigation"
            className="flex-1 overflow-y-auto px-3 py-4 space-y-1"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = item.isActive(pathname);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "bg-card border border-border text-foreground font-semibold shadow-sm"
                      : "border border-transparent text-muted-foreground hover:text-foreground hover:bg-muted/60",
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </nav>

          {/* Sidebar Footer */}
          <div className="p-3 border-t border-border space-y-2 shrink-0">
            <Link
              to="/referrals"
              className={cn(
                "block rounded-xl border p-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isReferralsActive
                  ? "bg-card border-border shadow-sm"
                  : "bg-card/60 border-border hover:bg-card",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <Gift className="h-3.5 w-3.5 text-muted-foreground" />
                  Invite friends
                </span>
                <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground" />
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground leading-snug">
                Share Corre and track your invites.
              </p>
            </Link>

            <a
              href={TELEGRAM_COMMUNITY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between rounded-lg px-3 py-2 text-xs text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>Community</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            </a>
          </div>
        </aside>

        {/* Main Scroll Area */}
        <div className="md:pl-60 min-h-screen flex flex-col bg-background text-foreground">
          {/* Top Utility Bar */}
          <header className="sticky top-0 z-30 h-14 bg-background/90 backdrop-blur-sm border-b border-border">
            <div className="h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
              {/* Left: Mobile brand mark / Desktop subtitle or title */}
              <div className="flex items-center gap-2.5 min-w-0">
                <Link
                  to="/home"
                  className="md:hidden flex items-center gap-2 shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <img
                    src="/corre_logo.png"
                    alt="Corre"
                    className="h-6 w-6 rounded-md object-contain"
                  />
                  <span className="font-serif text-xl font-normal tracking-tight text-foreground leading-none">
                    Corre
                  </span>
                </Link>

                {(title || subtitle) && (
                  <div className="hidden md:flex items-center gap-2 min-w-0">
                    {title && (
                      <span className="text-sm font-medium text-foreground truncate">
                        {title}
                      </span>
                    )}
                    {title && subtitle && (
                      <span
                        className="text-border select-none"
                        aria-hidden="true"
                      >
                        /
                      </span>
                    )}
                    {subtitle && (
                      <span className="text-xs text-muted-foreground truncate">
                        {subtitle}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Right: Utility Controls */}
              <div className="flex items-center gap-2 shrink-0">
                {authenticated ? (
                  <>
                    {/* 1. Calm AI Status Pill */}
                    {needsDelegation ? (
                      <button
                        type="button"
                        onClick={handleAuthorize}
                        disabled={authorizing}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-border bg-card text-xs font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <Sparkles className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        <span>
                          {authorizing ? "Authorizing..." : "Authorize AI"}
                        </span>
                      </button>
                    ) : isAiReady ? (
                      <Link
                        to="/ai-guide"
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-border bg-card text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0"
                          aria-hidden="true"
                        />
                        <span>AI Ready</span>
                      </Link>
                    ) : null}

                    {/* 2. Wallets Drawer Trigger */}
                    <button
                      type="button"
                      onClick={openWallets}
                      aria-label="Open wallets"
                      className="inline-flex items-center gap-1.5 h-8 px-2.5 sm:px-3 rounded-full border border-border bg-card text-xs font-medium text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Wallet className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                      <span className="hidden sm:inline">Wallets</span>
                    </button>

                    {/* 3. Theme Toggle */}
                    <button
                      type="button"
                      onClick={toggleTheme}
                      aria-label={
                        isDark
                          ? "Switch to light mode"
                          : "Switch to dark mode"
                      }
                      title={
                        isDark
                          ? "Switch to light mode"
                          : "Switch to dark mode"
                      }
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {isDark ? (
                        <Sun className="h-3.5 w-3.5" />
                      ) : (
                        <Moon className="h-3.5 w-3.5" />
                      )}
                    </button>

                    {/* 4. Account Dropdown */}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          aria-label="Account menu"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-border bg-muted text-xs font-semibold text-foreground hover:bg-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {initials}
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        align="end"
                        className="w-56 bg-popover border border-border"
                      >
                        <DropdownMenuLabel className="font-normal">
                          <div className="flex flex-col space-y-0.5">
                            <p className="text-sm font-medium text-foreground truncate">
                              {displayName}
                            </p>
                            {email && (
                              <p className="text-xs text-muted-foreground truncate">
                                {email}
                              </p>
                            )}
                          </div>
                        </DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem asChild>
                          <Link
                            to="/referrals"
                            className="flex items-center gap-2 cursor-pointer"
                          >
                            <Gift className="h-4 w-4 text-muted-foreground" />
                            <span>Invite friends</span>
                          </Link>
                        </DropdownMenuItem>
                        <DropdownMenuItem asChild>
                          <a
                            href={TELEGRAM_COMMUNITY_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <span className="flex items-center gap-2">
                              <ExternalLink className="h-4 w-4 text-muted-foreground" />
                              <span>Community</span>
                            </span>
                          </a>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onSelect={() => {
                            void logout();
                          }}
                          className="flex items-center gap-2 cursor-pointer text-muted-foreground focus:text-foreground"
                        >
                          <LogOut className="h-4 w-4" />
                          <span>Log out</span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </>
                ) : ready ? (
                  <>
                    {/* 1. Theme Toggle */}
                    <button
                      type="button"
                      onClick={toggleTheme}
                      aria-label={
                        isDark
                          ? "Switch to light mode"
                          : "Switch to dark mode"
                      }
                      title={
                        isDark
                          ? "Switch to light mode"
                          : "Switch to dark mode"
                      }
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {isDark ? (
                        <Sun className="h-3.5 w-3.5" />
                      ) : (
                        <Moon className="h-3.5 w-3.5" />
                      )}
                    </button>

                    {/* 2. In-place Log in pill (preserves MCP deep links) */}
                    <button
                      type="button"
                      onClick={() => login()}
                      className="inline-flex items-center justify-center h-8 px-4 rounded-full bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Log in
                    </button>
                  </>
                ) : null}
              </div>
            </div>
          </header>

          {/* Main Content Wrapper */}
          <main
            className={cn(
              "flex-1 w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 pb-24 md:pb-10",
              MAX_WIDTH_CLASSES[maxWidth],
            )}
          >
            {children}
          </main>
        </div>

        {/* Mobile Bottom Tab Bar */}
        <nav
          aria-label="Mobile navigation"
          className="fixed bottom-0 inset-x-0 z-40 md:hidden bg-card/95 backdrop-blur-md border-t border-border pb-[env(safe-area-inset-bottom)]"
        >
          <div className="grid grid-cols-5 h-16 px-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = item.isActive(pathname);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex flex-col items-center justify-center gap-1 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span
                    className={cn(
                      "inline-flex items-center justify-center h-7 w-11 rounded-full transition-colors",
                      active
                        ? "bg-primary text-primary-foreground"
                        : "bg-transparent",
                    )}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <span
                    className={cn(
                      "text-[11px] leading-none",
                      active ? "font-semibold" : "font-medium",
                    )}
                  >
                    {item.mobileLabel}
                  </span>
                </Link>
              );
            })}
          </div>
        </nav>

        {/* Shared Wallets Drawer */}
        <WalletsDrawer
          open={walletsOpen}
          onOpenChange={setWalletsOpen}
          wallets={portfolio.wallets}
          isLoading={portfolio.isLoading}
          isFetching={portfolio.isFetching}
          onRefresh={portfolio.refetch}
        />
      </div>
    </AppShellContext.Provider>
  );
}

export default AppShell;
