const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const LULO_TIMEOUT_MS = 10_000;

function getLuloApiKey(): string {
  return (process.env.LULO_API_KEY || process.env.VITE_LULO_API_KEY || "").trim();
}

function toFiniteNumber(val: unknown): number {
  const num = Number(val);
  return Number.isFinite(num) ? num : 0;
}

export interface LiveLuloBalance {
  shieldedBalance: number;
  protectedBalance: number;
  standardBalance: number;
  totalDeposited: number;
  totalInterestEarned: number;
  interestEarned: number;
  isFallback: boolean;
}

/**
 * Fetches real-time Lulo Savings Vault balances (Shielded pusdUsdBalance & Standard Vault) for a given wallet address.
 */
export async function fetchLiveLuloBalance(walletAddress: string): Promise<LiveLuloBalance> {
  let protectedBalance = 0;
  let standardBalance = 0;
  let totalDeposited = 0;
  let interestEarned = 0;
  let isFallback = true;

  if (!walletAddress) {
    return {
      shieldedBalance: 0,
      protectedBalance: 0,
      standardBalance: 0,
      totalDeposited: 0,
      totalInterestEarned: 0,
      interestEarned: 0,
      isFallback: false,
    };
  }

  const apiKey = getLuloApiKey();
  if (!apiKey) {
    return {
      shieldedBalance: 0,
      protectedBalance: 0,
      standardBalance: 0,
      totalDeposited: 0,
      totalInterestEarned: 0,
      interestEarned: 0,
      isFallback: true,
    };
  }

  try {
    const url = new URL("https://api.lulo.fi/v1/account.getAccount");
    url.searchParams.set("owner", walletAddress);

    const res = await fetch(url.toString(), {
      method: "GET",
      headers: {
        "x-api-key": apiKey,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(LULO_TIMEOUT_MS),
    });

    if (res.ok) {
      const data = (await res.json()) as any;
      const rawStandard = toFiniteNumber(data?.maxWithdrawable?.regular?.[USDC_MINT] ?? 0);
      const rawProtected = toFiniteNumber(data?.pusdUsdBalance ?? 0);
      const rawTotalDeposited =
        rawStandard === 0 && rawProtected === 0
          ? toFiniteNumber(data?.totalValue ?? data?.depositValue ?? 0)
          : rawStandard + rawProtected;

      const splitInterest =
        toFiniteNumber(data?.regularInterestEarned ?? 0) +
        toFiniteNumber(data?.protectedInterestEarned ?? 0);
      const rawInterest =
        splitInterest === 0 ? toFiniteNumber(data?.interestEarned ?? 0) : splitInterest;

      standardBalance = Number(rawStandard.toFixed(2));
      protectedBalance = Number(rawProtected.toFixed(2));
      totalDeposited = Number(rawTotalDeposited.toFixed(2));
      interestEarned = Number(rawInterest.toFixed(2));
      isFallback = false;
    }
  } catch (err) {
    console.warn("[MCP Rate] Failed to fetch live Lulo balances:", err);
  }

  return {
    shieldedBalance: protectedBalance,
    protectedBalance,
    standardBalance,
    totalDeposited,
    totalInterestEarned: interestEarned,
    interestEarned,
    isFallback,
  };
}

export interface LiveLuloYields {
  standardVaultAPY: string;
  shieldedVaultAPY: string;
  rawStandardAPY: number;
  rawShieldedAPY: number;
  regularApy: number;
  protectedApy: number;
  isFallback: boolean;
}

/**
 * Fetches real-time Lulo Savings Vault APY rates directly from Lulo protocol API.
 */
export async function fetchLiveLuloYields(): Promise<LiveLuloYields> {
  let standardVaultAPY = "8.5%";
  let shieldedVaultAPY = "6.2%";
  let rawStandardAPY = 8.5;
  let rawShieldedAPY = 6.2;
  let isFallback = true;

  try {
    const apiKey = getLuloApiKey();
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (apiKey) {
      headers["x-api-key"] = apiKey;
    }

    const res = await fetch("https://api.lulo.fi/v1/pool.getPools", {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(LULO_TIMEOUT_MS),
    });

    if (res.ok) {
      const data = (await res.json()) as any;
      const regularPool = data?.regular || data?.pools?.regular;
      const protectedPool = data?.protected || data?.pools?.protected;

      const parseApy = (val: unknown): number | null => {
        if (typeof val !== "number" && typeof val !== "string") return null;
        if (val === "") return null;
        const num = Number(val);
        if (!Number.isFinite(num) || num <= 0) return null;
        return num > 1 ? num : num * 100;
      };

      const regVal = parseApy(
        regularPool?.apy ?? regularPool?.depositApy ?? regularPool?.totalApy ?? regularPool?.interestRate
      );
      const protVal = parseApy(
        protectedPool?.apy ?? protectedPool?.depositApy ?? protectedPool?.totalApy ?? protectedPool?.interestRate
      );

      if (regVal !== null) {
        rawStandardAPY = regVal;
        standardVaultAPY = `${rawStandardAPY.toFixed(2)}%`;
      }
      if (protVal !== null) {
        rawShieldedAPY = protVal;
        shieldedVaultAPY = `${rawShieldedAPY.toFixed(2)}%`;
      }
      if (regVal !== null || protVal !== null) {
        isFallback = false;
      }
    }
  } catch (err) {
    console.warn("[MCP Rate] Failed to fetch live Lulo yields:", err);
  }

  return {
    standardVaultAPY,
    shieldedVaultAPY,
    rawStandardAPY,
    rawShieldedAPY,
    regularApy: rawStandardAPY,
    protectedApy: rawShieldedAPY,
    isFallback,
  };
}
