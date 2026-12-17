import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computePendingWithdrawalTiming,
  computeVaultDepositProjection,
  fetchVaultApy,
  formatSolscanTxUrl,
  mergePendingWithdrawals,
  parseVaultActionParam,
  truncateSignature,
  type PendingWithdrawalItem,
} from "./savingsHelpers.ts";

describe("parseVaultActionParam", () => {
  it("parses withdraw mode and trims amount case-insensitively on action value", () => {
    assert.deepEqual(parseVaultActionParam("?action=withdraw&amount=50"), {
      mode: "withdraw",
      amount: "50",
    });
    assert.deepEqual(
      parseVaultActionParam("?action=WITHDRAW&amount=%20125.5%20"),
      {
        mode: "withdraw",
        amount: "125.5",
      },
    );
  });

  it("defaults to deposit mode when action is omitted, deposit, or unknown", () => {
    assert.deepEqual(parseVaultActionParam("?amount=100"), {
      mode: "deposit",
      amount: "100",
    });
    assert.deepEqual(parseVaultActionParam("?action=deposit&amount="), {
      mode: "deposit",
      amount: null,
    });
    assert.deepEqual(parseVaultActionParam(""), {
      mode: "deposit",
      amount: null,
    });
    assert.deepEqual(parseVaultActionParam("?action=unknown"), {
      mode: "deposit",
      amount: null,
    });
  });
});

describe("computePendingWithdrawalTiming", () => {
  it("computes mid-cooldown progress, remaining time, and countdown label", () => {
    const timing = computePendingWithdrawalTiming({
      createdTimestampSec: 1_000_000,
      cooldownSeconds: 86_400,
      nowMs: (1_000_000 + 43_200) * 1000,
    });

    assert.equal(timing.readyAtMs, 1_086_400_000);
    assert.equal(timing.readyAtIso, new Date(1_086_400_000).toISOString());
    assert.equal(timing.remainingMs, 43_200_000);
    assert.equal(timing.progressPercent, 50);
    assert.equal(timing.canComplete, false);
    assert.equal(timing.countdownLabel, "12h 0m left");
  });

  it("formats under 1 minute and under 1 hour countdown labels", () => {
    const createdTimestampSec = 1_000_000;
    const cooldownSeconds = 3_600;
    const readyAtMs = (createdTimestampSec + cooldownSeconds) * 1000;

    const underMinute = computePendingWithdrawalTiming({
      createdTimestampSec,
      cooldownSeconds,
      nowMs: readyAtMs - 30_000,
    });
    assert.equal(underMinute.countdownLabel, "< 1m left");
    assert.equal(underMinute.canComplete, false);

    const underHour = computePendingWithdrawalTiming({
      createdTimestampSec,
      cooldownSeconds,
      nowMs: readyAtMs - 25 * 60_000,
    });
    assert.equal(underHour.countdownLabel, "25m left");
    assert.equal(underHour.canComplete, false);
  });

  it("marks expired and zero-cooldown withdrawals as ready to claim", () => {
    const expired = computePendingWithdrawalTiming({
      createdTimestampSec: 1_000_000,
      cooldownSeconds: 86_400,
      nowMs: 1_086_400_000,
    });
    assert.equal(expired.remainingMs, 0);
    assert.equal(expired.progressPercent, 100);
    assert.equal(expired.canComplete, true);
    assert.equal(expired.countdownLabel, "Ready to claim");

    const zeroCooldown = computePendingWithdrawalTiming({
      createdTimestampSec: 1_000_000,
      cooldownSeconds: 0,
      nowMs: 1_000_000_000,
    });
    assert.equal(zeroCooldown.remainingMs, 0);
    assert.equal(zeroCooldown.progressPercent, 100);
    assert.equal(zeroCooldown.canComplete, true);
    assert.equal(zeroCooldown.countdownLabel, "Ready to claim");
  });

  it("prefers valid readyAtIso and falls back cleanly on invalid readyAtIso", () => {
    const customReadyIso = new Date(1_050_000_000).toISOString();
    const withValidIso = computePendingWithdrawalTiming({
      createdTimestampSec: 1_000_000,
      cooldownSeconds: 86_400,
      readyAtIso: customReadyIso,
      nowMs: 1_025_000_000,
    });
    assert.equal(withValidIso.readyAtMs, 1_050_000_000);
    assert.equal(withValidIso.readyAtIso, customReadyIso);
    assert.equal(withValidIso.progressPercent, 50);

    const withInvalidIso = computePendingWithdrawalTiming({
      createdTimestampSec: 1_000_000,
      cooldownSeconds: 86_400,
      readyAtIso: "not-a-date",
      nowMs: 1_043_200_000,
    });
    assert.equal(withInvalidIso.readyAtMs, 1_086_400_000);

    const withEmptyIso = computePendingWithdrawalTiming({
      createdTimestampSec: 1_000_000,
      cooldownSeconds: 86_400,
      readyAtIso: "",
      nowMs: 1_043_200_000,
    });
    assert.equal(withEmptyIso.readyAtMs, 1_086_400_000);
  });
});

describe("mergePendingWithdrawals", () => {
  it("deduplicates by withdrawalId keeping DB entry, populates readyAt/canComplete, and sorts earliest-ready first", () => {
    const nowMs = 1_050_000_000;
    const dbItems: PendingWithdrawalItem[] = [
      {
        withdrawalId: 2,
        mintAddress: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        nativeAmount: "2000000",
        createdTimestamp: 1_000_000,
        cooldownSeconds: 86_400,
        readyAt: "",
        canComplete: false,
      },
      {
        withdrawalId: 1,
        mintAddress: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        nativeAmount: "1000000",
        createdTimestamp: 1_000_000,
        cooldownSeconds: 30_000,
        readyAt: "",
        canComplete: false,
      },
    ];

    const luloItems: PendingWithdrawalItem[] = [
      {
        withdrawalId: 2,
        mintAddress: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        nativeAmount: "9999999",
        createdTimestamp: 1_000_000,
        cooldownSeconds: 86_400,
        readyAt: new Date(1_086_400_000).toISOString(),
        canComplete: false,
      },
      {
        withdrawalId: 3,
        mintAddress: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        nativeAmount: "3000000",
        createdTimestamp: 1_000_000,
        cooldownSeconds: 60_000,
        readyAt: "",
        canComplete: false,
      },
    ];

    const merged = mergePendingWithdrawals(dbItems, luloItems, nowMs);
    assert.deepEqual(
      merged.map((item) => item.withdrawalId),
      [1, 3, 2],
    );
    // Keeps DB entry for withdrawalId 2
    assert.equal(merged[2].nativeAmount, "2000000");
    assert.equal(merged[2].readyAt, new Date(1_086_400_000).toISOString());
    assert.equal(merged[2].canComplete, false);
    // Item 1 (ready at 1_030_000_000 <= nowMs 1_050_000_000) is marked ready
    assert.equal(merged[0].readyAt, new Date(1_030_000_000).toISOString());
    assert.equal(merged[0].canComplete, true);
    // Item 3 (ready at 1_060_000_000 > nowMs 1_050_000_000) is populated and pending
    assert.equal(merged[1].readyAt, new Date(1_060_000_000).toISOString());
    assert.equal(merged[1].canComplete, false);
  });
});

describe("computeVaultDepositProjection", () => {
  it("computes compound monthly and annual USD projections for valid amounts and APY", () => {
    const projection = computeVaultDepositProjection(1000, 0.08);
    assert.equal(projection.valid, true);
    assert.ok(Math.abs(projection.yearlyUsd - 80) < 1e-9);
    const expectedMonthly = 1000 * (Math.pow(1.08, 1 / 12) - 1);
    assert.ok(Math.abs(projection.monthlyUsd - expectedMonthly) < 1e-9);

    const fromString = computeVaultDepositProjection(" 1000 ", 0.08);
    assert.equal(fromString.valid, true);
    assert.ok(Math.abs(fromString.yearlyUsd - 80) < 1e-9);
  });

  it("returns invalid zeroed projection for non-positive, non-numeric, or missing APY", () => {
    const invalidCases: Array<[string | number, number | null | undefined]> = [
      ["-500", 0.08],
      ["0", 0.08],
      [1000, null],
      [1000, undefined],
      [1000, 0],
      ["abc", 0.08],
    ];

    for (const [amount, apy] of invalidCases) {
      assert.deepEqual(computeVaultDepositProjection(amount, apy), {
        valid: false,
        monthlyUsd: 0,
        yearlyUsd: 0,
      });
    }
  });
});

describe("formatSolscanTxUrl & truncateSignature", () => {
  it("formats valid Solscan URLs and returns null for blank signatures", () => {
    assert.equal(
      formatSolscanTxUrl("5xK9abc"),
      "https://solscan.io/tx/5xK9abc",
    );
    assert.equal(
      formatSolscanTxUrl("  5xK9abc  "),
      "https://solscan.io/tx/5xK9abc",
    );
    assert.equal(formatSolscanTxUrl(""), null);
    assert.equal(formatSolscanTxUrl("   "), null);
  });

  it("truncates long signatures and preserves short trimmed signatures", () => {
    assert.equal(
      truncateSignature("1234567890abcdefghij"),
      "123456...efghij",
    );
    assert.equal(truncateSignature("  shortSig123  "), "shortSig123");
    assert.equal(truncateSignature("12345678901234"), "12345678901234");
  });
});

describe("fetchVaultApy", () => {
  it("returns null safely when VITE_LULO_API_KEY is not configured in Node", async () => {
    const apy = await fetchVaultApy("regular");
    assert.equal(apy, null);
  });
});
