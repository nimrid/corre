export type VaultActionMode = "deposit" | "withdraw";

export interface PendingWithdrawalItem {
  withdrawalId: number;
  mintAddress: string;
  nativeAmount: string;
  createdTimestamp: number;
  cooldownSeconds: number;
  readyAt: string;
  canComplete: boolean;
}

export interface PendingWithdrawalTiming {
  readyAtMs: number;
  readyAtIso: string;
  remainingMs: number;
  progressPercent: number;
  canComplete: boolean;
  countdownLabel: string;
}

export interface VaultDepositProjection {
  valid: boolean;
  monthlyUsd: number;
  yearlyUsd: number;
}

function clampNonNegativeNumber(
  raw: string | number | null | undefined,
): number {
  if (raw === null || raw === undefined) {
    return 0;
  }

  let parsed: number;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) {
      return 0;
    }
    parsed = Number(trimmed);
  } else if (typeof raw === "number") {
    parsed = raw;
  } else {
    return 0;
  }

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 0;
  }

  return parsed;
}

/**
 * Parses `?action=` and `?amount=` query parameters for vault deposit/withdraw flows.
 */
export function parseVaultActionParam(search: string): {
  mode: VaultActionMode;
  amount: string | null;
} {
  const params = new URLSearchParams(search);
  const rawAction = params.get("action")?.trim().toLowerCase();
  const mode: VaultActionMode =
    rawAction === "withdraw" ? "withdraw" : "deposit";

  const rawAmount = params.get("amount")?.trim() ?? "";
  return {
    mode,
    amount: rawAmount.length > 0 ? rawAmount : null,
  };
}

/**
 * Computes readiness timestamps, progress percentage, and countdown label for a
 * pending Lulo cooldown withdrawal.
 */
export function computePendingWithdrawalTiming(params: {
  createdTimestampSec: number;
  cooldownSeconds: number;
  readyAtIso?: string | null;
  nowMs?: number;
}): PendingWithdrawalTiming {
  const nowMs =
    typeof params.nowMs === "number" && Number.isFinite(params.nowMs)
      ? params.nowMs
      : Date.now();
  const createdTimestampSec = Number.isFinite(params.createdTimestampSec)
    ? params.createdTimestampSec
    : 0;
  const cooldownSeconds =
    Number.isFinite(params.cooldownSeconds) && params.cooldownSeconds > 0
      ? params.cooldownSeconds
      : 0;

  const createdMs = createdTimestampSec * 1000;
  const fallbackReadyAtMs = (createdTimestampSec + cooldownSeconds) * 1000;

  let readyAtMs = fallbackReadyAtMs;
  if (typeof params.readyAtIso === "string" && params.readyAtIso.trim()) {
    const parsedIsoMs = Date.parse(params.readyAtIso);
    if (Number.isFinite(parsedIsoMs)) {
      readyAtMs = parsedIsoMs;
    }
  }

  const readyAtIso = new Date(readyAtMs).toISOString();
  const remainingMs = Math.max(0, readyAtMs - nowMs);
  const canComplete = remainingMs === 0;

  const totalDurationMs = Math.max(0, readyAtMs - createdMs);
  const progressPercent =
    canComplete || totalDurationMs <= 0
      ? 100
      : Math.min(
          100,
          Math.max(
            0,
            ((totalDurationMs - remainingMs) / totalDurationMs) * 100,
          ),
        );

  let countdownLabel: string;
  if (canComplete) {
    countdownLabel = "Ready to claim";
  } else if (remainingMs < 60_000) {
    countdownLabel = "< 1m left";
  } else {
    const totalMinutes = Math.floor(remainingMs / 60_000);
    const hours = Math.floor(totalMinutes / 60);
    const mins = totalMinutes % 60;
    countdownLabel = hours > 0 ? `${hours}h ${mins}m left` : `${mins}m left`;
  }

  return {
    readyAtMs,
    readyAtIso,
    remainingMs,
    progressPercent,
    canComplete,
    countdownLabel,
  };
}

/**
 * Merges DB-cached and Lulo-live pending withdrawals, preserving DB entries on
 * duplicate `withdrawalId`s, populating missing readiness fields, and sorting
 * earliest-ready first.
 */
export function mergePendingWithdrawals(
  dbItems: readonly PendingWithdrawalItem[],
  luloItems: readonly PendingWithdrawalItem[],
  nowMs?: number,
): PendingWithdrawalItem[] {
  const byId = new Map<
    number,
    { item: PendingWithdrawalItem; readyAtMs: number }
  >();

  const normalizeAndInsert = (raw: PendingWithdrawalItem) => {
    if (byId.has(raw.withdrawalId)) {
      return;
    }

    const timing = computePendingWithdrawalTiming({
      createdTimestampSec: raw.createdTimestamp,
      cooldownSeconds: raw.cooldownSeconds,
      readyAtIso: raw.readyAt,
      nowMs,
    });

    const hasValidReadyAt =
      typeof raw.readyAt === "string" &&
      raw.readyAt.trim().length > 0 &&
      Number.isFinite(Date.parse(raw.readyAt));

    byId.set(raw.withdrawalId, {
      readyAtMs: timing.readyAtMs,
      item: {
        ...raw,
        readyAt: hasValidReadyAt ? raw.readyAt : timing.readyAtIso,
        canComplete: Boolean(raw.canComplete) || timing.canComplete,
      },
    });
  };

  for (const item of dbItems) {
    normalizeAndInsert(item);
  }
  for (const item of luloItems) {
    normalizeAndInsert(item);
  }

  return Array.from(byId.values())
    .sort(
      (a, b) =>
        a.readyAtMs - b.readyAtMs || a.item.withdrawalId - b.item.withdrawalId,
    )
    .map((entry) => entry.item);
}

/**
 * Computes projected monthly and annual USD earnings from a deposit amount and APY.
 */
export function computeVaultDepositProjection(
  amountRaw: string | number,
  apy: number | null | undefined,
): VaultDepositProjection {
  const amount = clampNonNegativeNumber(amountRaw);
  if (
    amount <= 0 ||
    typeof apy !== "number" ||
    !Number.isFinite(apy) ||
    apy <= 0
  ) {
    return {
      valid: false,
      monthlyUsd: 0,
      yearlyUsd: 0,
    };
  }

  return {
    valid: true,
    monthlyUsd: amount * (Math.pow(1 + apy, 1 / 12) - 1),
    yearlyUsd: amount * apy,
  };
}

/**
 * Formats a Solscan transaction URL, or returns null when the signature is blank.
 */
export function formatSolscanTxUrl(signature: string): string | null {
  const trimmed = typeof signature === "string" ? signature.trim() : "";
  if (!trimmed) {
    return null;
  }
  return `https://solscan.io/tx/${encodeURIComponent(trimmed)}`;
}

/**
 * Truncates long transaction signatures to `6...6`, keeping short strings verbatim.
 */
export function truncateSignature(signature: string): string {
  const trimmed = typeof signature === "string" ? signature.trim() : "";
  if (trimmed.length <= 14) {
    return trimmed;
  }
  return `${trimmed.slice(0, 6)}...${trimmed.slice(-6)}`;
}

/**
 * Fetches the live APY for a Lulo vault (`regular` or `protected`), returning `null`
 * if the API key is missing or the request fails.
 */
export async function fetchVaultApy(
  vaultType: "regular" | "protected",
): Promise<number | null> {
  try {
    const apiKey = import.meta.env?.VITE_LULO_API_KEY;
    if (!apiKey) {
      return null;
    }

    const res = await fetch("https://api.lulo.fi/v1/pool.getPools", {
      method: "GET",
      headers: {
        "x-api-key": apiKey,
        "Content-Type": "application/json",
      },
    });

    if (!res.ok) {
      return null;
    }

    const data = (await res.json()) as {
      regular?: { apy?: unknown };
      protected?: { apy?: unknown };
    } | null;

    const apy = data?.[vaultType]?.apy;
    return typeof apy === "number" && Number.isFinite(apy) ? apy : null;
  } catch {
    return null;
  }
}
