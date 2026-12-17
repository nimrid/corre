export interface ChartThemePalette {
  colorTheme: "light" | "dark";
  backgroundColor: string;
  widgetFontColor: string;
  fontColor: string;
  gridLineColor: string;
  positiveStroke: string;
  negativeStroke: string;
}

/**
 * Parses a raw numeric or string input and clamps invalid or negative values to 0.
 */
export function clampNonNegativeNumber(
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
 * Computes a floored percentage string of an available balance so Max/100% never
 * rounds above the user's actual balance, while compensating for IEEE-754 drift.
 */
export function computePercentageAmount(
  available: number | null | undefined,
  fraction: number,
  maxDecimals = 6,
): string {
  if (
    typeof available !== "number" ||
    !Number.isFinite(available) ||
    available <= 0 ||
    typeof fraction !== "number" ||
    !Number.isFinite(fraction) ||
    fraction <= 0
  ) {
    return "";
  }

  const decimals = Number.isFinite(maxDecimals)
    ? Math.max(0, Math.min(18, Math.floor(maxDecimals)))
    : 6;
  const factor = 10 ** decimals;
  const scaled = available * fraction * factor;

  // Compensate for binary floating-point drift (e.g. 1.15 * 100 === 114.99999999999999)
  // while guaranteeing a fractional chip <= 100% never exceeds `available`.
  let floored = Math.floor(scaled + Math.max(1e-12, scaled * 1e-12)) / factor;
  if (fraction <= 1 && floored > available) {
    floored = Math.floor(scaled) / factor;
  }

  if (!Number.isFinite(floored) || floored <= 0) {
    return "";
  }

  if (decimals === 0) {
    return String(floored);
  }

  return floored.toFixed(decimals).replace(/\.?0+$/, "");
}

const DARK_CHART_PALETTE: ChartThemePalette = {
  colorTheme: "dark",
  backgroundColor: "#14110E",
  widgetFontColor: "#F4F1ED",
  fontColor: "#9D968F",
  gridLineColor: "rgba(244, 241, 237, 0.08)",
  positiveStroke: "#4ADE80",
  negativeStroke: "#F87171",
};

const LIGHT_CHART_PALETTE: ChartThemePalette = {
  colorTheme: "light",
  backgroundColor: "#ffffff",
  widgetFontColor: "#15100E",
  fontColor: "#59504B",
  gridLineColor: "rgba(21, 16, 14, 0.06)",
  positiveStroke: "#157347",
  negativeStroke: "#C81E32",
};

/**
 * Returns Bone White (light) or Warm Obsidian (dark) palette tokens for charts.
 */
export function getChartThemePalette(
  resolvedTheme: string | undefined,
): ChartThemePalette {
  return resolvedTheme === "dark"
    ? { ...DARK_CHART_PALETTE }
    : { ...LIGHT_CHART_PALETTE };
}
