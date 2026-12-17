import React from "react";
import { ArrowLeft, RefreshCw, Building2, Info, Wallet } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import type { RwaTokenConfig } from "@/config/rwaTokens";

interface RwaHeaderMetricsProps {
  rwaConfig: RwaTokenConfig;
  unitPrice: number;
  feePct: number;
  vaultBal: string;
  isActive: boolean;
  loading: boolean;
  onRefresh: () => void;
}

export const RwaHeaderMetrics: React.FC<RwaHeaderMetricsProps> = ({
  rwaConfig,
  unitPrice,
  feePct,
  vaultBal,
  isActive,
  loading,
  onRefresh,
}) => {
  const currPrefix = rwaConfig.payoutSymbol === "cNGN" ? "₦" : "$";

  return (
    <>
      {/* Top Navigation & Refresh */}
      <div className="flex items-center justify-between gap-3">
        <Link
          to="/invest/private-market"
          className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to African Markets</span>
        </Link>
        <Button
          variant="outline"
          size="sm"
          className="rounded-full gap-1.5 text-xs border-border bg-card hover:bg-muted text-foreground"
          onClick={onRefresh}
          disabled={loading}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </Button>
      </div>

      {/* Editorial Asset Header */}
      <div className="rounded-2xl border border-border bg-brand-bg p-6">
        <div className="flex items-start sm:items-center gap-4">
          <Avatar className="w-14 h-14 rounded-2xl border border-border bg-card shrink-0">
            <AvatarImage
              src={rwaConfig.icon}
              alt={rwaConfig.name}
              className="object-cover"
            />
            <AvatarFallback className="rounded-2xl bg-muted text-foreground font-mono text-base font-semibold">
              {rwaConfig.symbol.slice(0, 2)}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1 space-y-2">
            <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-foreground">
              {rwaConfig.name}
            </h1>
            <div className="flex items-center gap-2 flex-wrap">
              <Badge variant="outline" className="font-mono text-xs bg-card">
                {rwaConfig.symbol}
              </Badge>
              <Badge variant="secondary" className="text-xs">
                {rwaConfig.category}
              </Badge>
              <span className="text-xs text-muted-foreground inline-flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 shrink-0" />
                <span>{rwaConfig.issuer}</span>
                {rwaConfig.location && <span>&bull; {rwaConfig.location}</span>}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 5-Metric Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3">
        <div className="rounded-2xl border border-border bg-card p-3.5 space-y-1 min-w-0">
          <span className="text-xs text-muted-foreground block">Unit Price</span>
          <p className="font-mono tabular-nums text-lg font-semibold text-foreground">
            {currPrefix}
            {unitPrice.toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}{" "}
            <span className="text-xs font-normal text-muted-foreground">
              {rwaConfig.payoutSymbol}
            </span>
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-3.5 space-y-1 min-w-0">
          <span className="text-xs text-muted-foreground block">Min. Order</span>
          <p className="font-mono tabular-nums text-lg font-semibold text-foreground">
            {rwaConfig.minBuyCostPayout
              ? `${currPrefix}${rwaConfig.minBuyCostPayout.toLocaleString()}`
              : "None"}
            {rwaConfig.minBuyShares ? (
              <span className="text-xs font-normal text-muted-foreground block">
                ({rwaConfig.minBuyShares.toLocaleString()} {rwaConfig.symbol})
              </span>
            ) : null}
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-3.5 space-y-1 min-w-0">
          <span className="text-xs text-muted-foreground block">Trading Fee</span>
          <p className="font-mono tabular-nums text-lg font-semibold text-foreground">
            {feePct}%
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-3.5 space-y-1 min-w-0">
          <span className="text-xs text-muted-foreground block">Vault Liquidity</span>
          <p className="font-mono tabular-nums text-lg font-semibold text-foreground truncate">
            {vaultBal}
          </p>
        </div>

        <div className="col-span-2 sm:col-span-2 xl:col-span-1 rounded-2xl border border-border bg-card p-3.5 space-y-1 min-w-0">
          <span className="text-xs text-muted-foreground block">Status</span>
          <div className="flex items-center gap-1.5 pt-1">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                isActive
                  ? "bg-emerald-600 dark:bg-emerald-400"
                  : "bg-amber-600 dark:bg-amber-400"
              }`}
            />
            <span className="text-sm font-semibold text-foreground">
              {isActive ? "Active" : "Pending Activation"}
            </span>
          </div>
        </div>
      </div>

      {/* Inactive Notice Banner */}
      {!isActive && (
        <div className="rounded-2xl bg-amber-500/10 border border-amber-500/25 p-4 flex items-start gap-3 text-xs text-amber-800 dark:text-amber-300">
          <Info className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <span className="font-semibold text-sm block text-foreground">
              Trading Pending Activation
            </span>
            <span>
              The {rwaConfig.symbol} token vault is verified on-chain (
              <span className="font-mono tabular-nums">{vaultBal}</span> units vaulted). The issuer ({rwaConfig.issuer}) will open
              active trading shortly. You can preview all term sheet details, quotes,
              and swap routes below.
            </span>
          </div>
        </div>
      )}
    </>
  );
};

interface RwaPositionCardProps {
  rwaConfig: RwaTokenConfig;
  unitPrice: number;
  userRwaShares: number | null;
  userUsdcBalance: number | null;
  userCngnBalance: number | null;
  userSolBalance: number | null;
  onOpenTrade: (direction: "buy" | "sell") => void;
}

export const RwaPositionCard: React.FC<RwaPositionCardProps> = ({
  rwaConfig,
  unitPrice,
  userRwaShares,
  userUsdcBalance,
  userCngnBalance,
  userSolBalance,
  onOpenTrade,
}) => {
  const currPrefix = rwaConfig.payoutSymbol === "cNGN" ? "₦" : "$";
  const holdingsValue = (userRwaShares ?? 0) * unitPrice;
  const hasShares = userRwaShares !== null && userRwaShares > 0;

  return (
    <div className="rounded-2xl border border-border bg-card p-6 space-y-5">
      {/* Header row */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          YOUR POSITION
        </span>
        <Wallet className="w-4 h-4 text-muted-foreground" />
      </div>

      {/* Live unit holdings + estimated value */}
      <div className="space-y-1">
        <p className="font-mono tabular-nums text-2xl font-semibold text-foreground">
          {userRwaShares !== null ? userRwaShares.toFixed(4) : "0.0000"}{" "}
          <span className="text-sm font-medium text-muted-foreground">
            {rwaConfig.symbol}
          </span>
        </p>
        <p className="font-mono tabular-nums text-xs text-muted-foreground">
          Est. Value: {currPrefix}
          {holdingsValue.toLocaleString(undefined, {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}{" "}
          {rwaConfig.payoutSymbol}
        </p>
      </div>

      {/* Available balances + SOL gas indicator */}
      <div className="pt-3 border-t border-border/60 space-y-2 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">Available USDC</span>
          <span className="font-mono tabular-nums font-medium text-foreground">
            {userUsdcBalance !== null ? `${userUsdcBalance.toFixed(2)} USDC` : "—"}
          </span>
        </div>

        {rwaConfig.payoutSymbol === "cNGN" && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Available cNGN</span>
            <span className="font-mono tabular-nums font-medium text-foreground">
              {userCngnBalance !== null ? `${userCngnBalance.toFixed(2)} cNGN` : "—"}
            </span>
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground" title="SOL required for network transaction fees">
            Network gas (SOL)
          </span>
          <span className="font-mono tabular-nums text-muted-foreground">
            {userSolBalance !== null ? `${userSolBalance.toFixed(3)} SOL` : "—"}
          </span>
        </div>
      </div>

      {/* Primary Buy / Secondary Sell pills */}
      <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row gap-2.5">
        <Button
          type="button"
          variant="default"
          className="w-full sm:flex-1 lg:w-full lg:flex-none xl:flex-1 h-10 rounded-full font-semibold"
          onClick={() => onOpenTrade("buy")}
        >
          Buy {rwaConfig.symbol}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="w-full sm:flex-1 lg:w-full lg:flex-none xl:flex-1 h-10 rounded-full font-semibold"
          disabled={!hasShares}
          onClick={() => onOpenTrade("sell")}
        >
          Sell
        </Button>
      </div>
    </div>
  );
};
