export type WalletNetwork = "solana" | "arc";

export interface RawWalletInput {
  address?: string | null;
  network: WalletNetwork;
  label?: string;
  isLinked?: boolean;
}

export interface NormalizedWallet {
  address: string;
  network: WalletNetwork;
  label: string;
  isLinked: boolean;
}

export interface PortfolioSummaryInput {
  solanaCashUsd?: number;
  arcCashUsd?: number;
  standardSavingsUsd?: number;
  shieldedSavingsUsd?: number;
  pendingWithdrawalUsd?: number;
  usStocksUsd?: number;
  africanMarketsUsd?: number;
}

export interface PortfolioSummary {
  cashUsd: number;
  solanaCashUsd: number;
  arcCashUsd: number;
  savingsUsd: number;
  standardSavingsUsd: number;
  shieldedSavingsUsd: number;
  pendingWithdrawalUsd: number;
  usStocksUsd: number;
  africanMarketsUsd: number;
  totalUsd: number;
}

export type ActivityCategory = "trades" | "savings" | "transfers" | "bank";
export type ActivityFilter = "all" | ActivityCategory;

const USDC_DECIMALS = 1_000_000;

function safeUsdValue(value?: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return value;
}

export function dedupeWallets(inputs: RawWalletInput[]): NormalizedWallet[] {
  const seen = new Set<string>();
  const result: NormalizedWallet[] = [];

  for (const input of inputs) {
    if (!input?.address || typeof input.address !== "string") {
      continue;
    }

    const address = input.address.trim();
    if (!address) {
      continue;
    }

    const isCaseInsensitive =
      input.network === "arc" || address.startsWith("0x") || address.startsWith("0X");
    const dedupeKey = `${input.network}:${isCaseInsensitive ? address.toLowerCase() : address}`;

    if (seen.has(dedupeKey)) {
      continue;
    }
    seen.add(dedupeKey);

    const isLinked = Boolean(input.isLinked);
    const trimmedLabel = input.label?.trim();
    const label = trimmedLabel || (isLinked ? "Linked" : "Embedded");

    result.push({
      address,
      network: input.network,
      label,
      isLinked,
    });
  }

  return result;
}

export function parsePendingUsdcAmount(
  nativeAmount: string | number | null | undefined,
): number {
  if (nativeAmount === null || nativeAmount === undefined) {
    return 0;
  }

  if (typeof nativeAmount === "string") {
    const trimmed = nativeAmount.trim();
    if (!trimmed) {
      return 0;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return 0;
    }
    return parsed / USDC_DECIMALS;
  }

  if (typeof nativeAmount === "number") {
    if (!Number.isFinite(nativeAmount) || nativeAmount <= 0) {
      return 0;
    }
    return nativeAmount / USDC_DECIMALS;
  }

  return 0;
}

export function computePortfolioSummary(
  input: PortfolioSummaryInput,
): PortfolioSummary {
  const solanaCashUsd = safeUsdValue(input.solanaCashUsd);
  const arcCashUsd = safeUsdValue(input.arcCashUsd);
  const standardSavingsUsd = safeUsdValue(input.standardSavingsUsd);
  const shieldedSavingsUsd = safeUsdValue(input.shieldedSavingsUsd);
  const pendingWithdrawalUsd = safeUsdValue(input.pendingWithdrawalUsd);
  const usStocksUsd = safeUsdValue(input.usStocksUsd);
  const africanMarketsUsd = safeUsdValue(input.africanMarketsUsd);

  const cashUsd = solanaCashUsd + arcCashUsd;
  const savingsUsd = standardSavingsUsd + shieldedSavingsUsd + pendingWithdrawalUsd;
  const totalUsd = cashUsd + savingsUsd + usStocksUsd + africanMarketsUsd;

  return {
    cashUsd,
    solanaCashUsd,
    arcCashUsd,
    savingsUsd,
    standardSavingsUsd,
    shieldedSavingsUsd,
    pendingWithdrawalUsd,
    usStocksUsd,
    africanMarketsUsd,
    totalUsd,
  };
}

export function filterActivityCategory(
  itemType: ActivityCategory,
  activeFilter: ActivityFilter,
): boolean {
  if (activeFilter === "all") {
    return true;
  }
  return itemType === activeFilter;
}
