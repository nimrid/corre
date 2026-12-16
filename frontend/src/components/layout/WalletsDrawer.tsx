import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, RefreshCw, Wallet } from "lucide-react";
import { toast } from "sonner";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { WalletQRDialog } from "@/components/dashboard/WalletComponents";
import type { WalletWithBalance } from "@/hooks/usePortfolioBalances";
import type { WalletNetwork } from "@/utils/portfolioMath";
import { cn } from "@/lib/utils";

export interface WalletsDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  wallets: WalletWithBalance[];
  isLoading: boolean;
  isFetching?: boolean;
  onRefresh: () => void | Promise<unknown>;
}

const USD_FORMATTER = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function truncateAddress(address: string): string {
  if (!address) return "";
  if (address.length <= 14) return address;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

function formatWalletOrigin(wallet: WalletWithBalance): string {
  const networkName = wallet.network === "arc" ? "Arc" : "Solana";
  const rawLabel = wallet.label?.trim();
  const origin =
    !rawLabel || rawLabel.toLowerCase() === "privy"
      ? wallet.isLinked
        ? "Linked"
        : "Embedded"
      : rawLabel;
  return `${origin} · ${networkName}`;
}

function dedupeByNetwork(
  wallets: WalletWithBalance[],
  network: WalletNetwork,
): WalletWithBalance[] {
  const seen = new Set<string>();
  const result: WalletWithBalance[] = [];

  for (const wallet of wallets) {
    if (wallet.network !== network || !wallet.address) continue;
    const key =
      network === "arc" ? wallet.address.toLowerCase() : wallet.address;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(wallet);
  }

  return result;
}

export function WalletsDrawer({
  open,
  onOpenChange,
  wallets,
  isLoading,
  isFetching = false,
  onRefresh,
}: WalletsDrawerProps) {
  const [activeNetwork, setActiveNetwork] = useState<WalletNetwork>("solana");
  const [copiedAddress, setCopiedAddress] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const solanaWallets = useMemo(
    () => dedupeByNetwork(wallets, "solana"),
    [wallets],
  );
  const arcWallets = useMemo(
    () => dedupeByNetwork(wallets, "arc"),
    [wallets],
  );

  const visibleWallets =
    activeNetwork === "solana" ? solanaWallets : arcWallets;
  const activeNetworkLabel = activeNetwork === "solana" ? "Solana" : "Arc";

  const networkTotalUsd = useMemo(
    () =>
      visibleWallets.reduce(
        (sum, wallet) =>
          sum + (Number.isFinite(wallet.balanceUsd) ? wallet.balanceUsd : 0),
        0,
      ),
    [visibleWallets],
  );

  const handleRefresh = useCallback(async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setIsRefreshing(false);
    }
  }, [isRefreshing, onRefresh]);

  const handleCopy = useCallback(async (address: string) => {
    try {
      await navigator.clipboard.writeText(address);
      setCopiedAddress(address);
      toast.success("Address copied", {
        description: truncateAddress(address),
      });
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedAddress(null);
      }, 1500);
    } catch {
      toast.error("Could not copy address");
    }
  }, []);

  const spinning = isLoading || isFetching || isRefreshing;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-md bg-background border-l border-border flex flex-col p-6"
      >
        <SheetHeader className="space-y-1 text-left pr-8">
          <div className="flex items-center justify-between gap-2">
            <SheetTitle className="font-serif text-2xl font-normal tracking-tight text-foreground">
              Your wallets
            </SheetTitle>
            <button
              type="button"
              onClick={handleRefresh}
              disabled={spinning}
              aria-label="Refresh wallet balances"
              title="Refresh balances"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", spinning && "animate-spin")}
              />
            </button>
          </div>
          <SheetDescription className="text-xs text-muted-foreground">
            Receive USDC or inspect balances by network.
          </SheetDescription>
        </SheetHeader>

        {/* Segmented network tabs */}
        <div
          role="tablist"
          aria-label="Wallet network"
          className="mt-5 grid grid-cols-2 gap-1 rounded-xl bg-muted p-1 border border-border/70"
        >
          {(
            [
              { id: "solana", label: "Solana", count: solanaWallets.length },
              { id: "arc", label: "Arc", count: arcWallets.length },
            ] as const
          ).map((tab) => {
            const active = activeNetwork === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveNetwork(tab.id)}
                className={cn(
                  "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "bg-card text-foreground font-medium border border-border/80 shadow-sm"
                    : "border border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                <span>{tab.label}</span>
                {tab.count > 0 && (
                  <span className="font-mono tabular-nums text-[11px] text-muted-foreground">
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Network subtotal bar */}
        <div className="mt-4 flex items-center justify-between px-1 text-xs">
          <span className="text-muted-foreground">
            {activeNetworkLabel} balance
          </span>
          {isLoading ? (
            <Skeleton className="h-4 w-20" />
          ) : (
            <span className="font-mono tabular-nums font-medium text-foreground">
              {USD_FORMATTER.format(networkTotalUsd)} USDC
            </span>
          )}
        </div>

        {/* Wallet list */}
        <div
          role="tabpanel"
          aria-label={`${activeNetworkLabel} wallets`}
          className="mt-3 flex-1 overflow-y-auto space-y-2.5 pr-0.5"
        >
          {visibleWallets.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-card/50 px-5 py-10 text-center">
              <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <Wallet className="h-4 w-4" />
              </div>
              <p className="text-sm font-medium text-foreground">
                No {activeNetworkLabel} wallet connected yet
              </p>
              <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                Your {activeNetworkLabel} address appears here once created or
                linked to your account.
              </p>
            </div>
          ) : (
            visibleWallets.map((wallet) => {
              const originLabel = formatWalletOrigin(wallet);
              const isCopied = copiedAddress === wallet.address;

              return (
                <div
                  key={`${wallet.network}:${wallet.address}`}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 transition-colors hover:border-foreground/20"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <p className="text-xs font-medium text-muted-foreground truncate">
                      {originLabel}
                    </p>
                    <div className="flex items-center gap-1.5">
                      <span
                        className="font-mono text-sm text-foreground tabular-nums truncate"
                        title={wallet.address}
                      >
                        {truncateAddress(wallet.address)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(wallet.address)}
                        aria-label={`Copy ${originLabel} address`}
                        title="Copy address"
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {isCopied ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <div className="shrink-0 text-muted-foreground hover:text-foreground transition-colors">
                        <WalletQRDialog
                          address={wallet.address}
                          label={originLabel}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    {isLoading ? (
                      <div className="space-y-1.5">
                        <Skeleton className="h-4 w-20 ml-auto" />
                        <Skeleton className="h-3 w-10 ml-auto" />
                      </div>
                    ) : (
                      <>
                        <p className="font-mono tabular-nums text-sm font-semibold text-foreground">
                          {USD_FORMATTER.format(wallet.balanceUsd)}
                        </p>
                        <p className="font-mono text-[11px] text-muted-foreground">
                          USDC
                        </p>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

export default WalletsDrawer;
