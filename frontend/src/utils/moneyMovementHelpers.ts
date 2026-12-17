export type TransferNetwork = "solana" | "arc";
export type TransferToken = "SOL" | "USDC";

export interface SendWalletParams {
  network: TransferNetwork | null;
  token: TransferToken | null;
  address: string | null;
  amount: string | null;
}

export interface RampQueryParams {
  network: TransferNetwork | null;
  amount: string | null;
}

const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;

function parseNetworkParam(raw: string | null): TransferNetwork | null {
  const normalized = raw?.trim().toLowerCase() ?? "";
  if (normalized === "solana" || normalized === "arc") {
    return normalized;
  }
  return null;
}

function parsePositiveAmountParam(raw: string | null): string | null {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) {
    return null;
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }
  return trimmed;
}

/**
 * Parses `/send/wallet` MCP deep-link query parameters, validating numeric
 * amounts, normalizing network/token case, inferring `arc` + `USDC` for EVM
 * `0x` addresses when network is omitted, and enforcing `USDC` on Arc.
 */
export function parseSendWalletParams(search: string): SendWalletParams {
  const params = new URLSearchParams(search);

  const rawAddress = params.get("address")?.trim() ?? "";
  const address = rawAddress.length > 0 ? rawAddress : null;

  let network = parseNetworkParam(params.get("network"));
  if (network === null && address !== null && EVM_ADDRESS_RE.test(address)) {
    network = "arc";
  }

  const rawToken = params.get("token")?.trim().toUpperCase() ?? "";
  let token: TransferToken | null =
    rawToken === "SOL" || rawToken === "USDC" ? rawToken : null;

  if (network === "arc") {
    token = "USDC";
  }

  const amount = parsePositiveAmountParam(params.get("amount"));

  return {
    network,
    token,
    address,
    amount,
  };
}

/**
 * Parses `/buy-usdc/naira` and `/send/bank/africa` MCP deep-link query params.
 */
export function parseRampQueryParams(search: string): RampQueryParams {
  const params = new URLSearchParams(search);
  return {
    network: parseNetworkParam(params.get("network")),
    amount: parsePositiveAmountParam(params.get("amount")),
  };
}

function parsePositiveDecimal(
  num: number,
): { intPart: string; fracPart: string } | null {
  if (!Number.isFinite(num) || num <= 0) {
    return null;
  }
  const str = num.toString().toLowerCase();
  if (str.includes("e")) {
    const [mantissa, expStr] = str.split("e");
    const exp = Number.parseInt(expStr, 10);
    const [mInt, mFrac = ""] = mantissa.split(".");
    const digits = mInt + mFrac;
    const decimalPos = mInt.length + exp;
    if (decimalPos <= 0) {
      return { intPart: "0", fracPart: "0".repeat(-decimalPos) + digits };
    }
    if (decimalPos >= digits.length) {
      return {
        intPart: digits + "0".repeat(decimalPos - digits.length),
        fracPart: "",
      };
    }
    return {
      intPart: digits.slice(0, decimalPos),
      fracPart: digits.slice(decimalPos),
    };
  }
  const [intPart, fracPart = ""] = str.split(".");
  return { intPart, fracPart };
}

/**
 * Computes a safe sendable `Max` amount string by subtracting an optional gas
 * reserve and flooring (never rounding up) to `maxDecimals` without IEEE-754
 * precision drift. Returns `""` when nothing spendable remains.
 */
export function computeSafeSendMax(
  balance: number | null | undefined,
  options?: { gasReserve?: number; maxDecimals?: number },
): string {
  if (typeof balance !== "number") {
    return "";
  }
  const balDec = parsePositiveDecimal(balance);
  if (!balDec) {
    return "";
  }

  const rawReserve = options?.gasReserve ?? 0;
  if (typeof rawReserve === "number" && rawReserve === Number.POSITIVE_INFINITY) {
    return "";
  }
  const resDec =
    typeof rawReserve === "number" && Number.isFinite(rawReserve) && rawReserve > 0
      ? parsePositiveDecimal(rawReserve)
      : null;

  const rawMaxDecimals = options?.maxDecimals ?? 6;
  const maxDecimals =
    typeof rawMaxDecimals === "number" &&
    Number.isFinite(rawMaxDecimals) &&
    rawMaxDecimals >= 0
      ? Math.floor(rawMaxDecimals)
      : 6;

  const workScale = Math.max(
    maxDecimals,
    balDec.fracPart.length,
    resDec ? resDec.fracPart.length : 0,
  );

  const balScaled = BigInt(
    balDec.intPart + balDec.fracPart.padEnd(workScale, "0"),
  );
  const resScaled = resDec
    ? BigInt(resDec.intPart + resDec.fracPart.padEnd(workScale, "0"))
    : 0n;

  const diffScaled = balScaled - resScaled;
  if (diffScaled <= 0n) {
    return "";
  }

  const factor = 10n ** BigInt(workScale - maxDecimals);
  const floored = diffScaled / factor;
  if (floored <= 0n) {
    return "";
  }

  if (maxDecimals === 0) {
    return floored.toString();
  }

  const padded = floored.toString().padStart(maxDecimals + 1, "0");
  const whole = padded.slice(0, padded.length - maxDecimals);
  const frac = padded.slice(padded.length - maxDecimals).replace(/0+$/, "");
  return frac.length > 0 ? `${whole}.${frac}` : whole;
}

/**
 * Normalizes referral labels by replacing legacy `"Fren"` phrasing with `"Friend"`
 * and providing a friendly fallback when blank.
 */
export function formatReferralName(rawName: string | null | undefined): string {
  const trimmed = typeof rawName === "string" ? rawName.trim() : "";
  if (!trimmed) {
    return "Invited friend";
  }
  return trimmed.replace(/\bfren\b/gi, "Friend");
}

/**
 * Truncates long wallet addresses to `head...tail`, preserving short strings verbatim.
 */
export function truncateAddress(
  address: string | null | undefined,
  head = 6,
  tail = 4,
): string {
  const trimmed = typeof address === "string" ? address.trim() : "";
  if (!trimmed) {
    return "";
  }
  const safeHead = Number.isFinite(head) && head >= 0 ? Math.floor(head) : 6;
  const safeTail = Number.isFinite(tail) && tail >= 0 ? Math.floor(tail) : 4;
  if (trimmed.length <= safeHead + safeTail + 3) {
    return trimmed;
  }
  const suffix = safeTail > 0 ? trimmed.slice(-safeTail) : "";
  return `${trimmed.slice(0, safeHead)}...${suffix}`;
}
