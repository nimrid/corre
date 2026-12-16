import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  dedupeWallets,
  parsePendingUsdcAmount,
  computePortfolioSummary,
  filterActivityCategory,
} from "./portfolioMath.ts";

describe("dedupeWallets", () => {
  it("deduplicates Solana wallets by exact address and keeps the first label", () => {
    const result = dedupeWallets([
      {
        address: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
        network: "solana",
        label: "Embedded",
        isLinked: false,
      },
      {
        address: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
        network: "solana",
        label: "Linked",
        isLinked: true,
      },
      {
        address: "9xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
        network: "solana",
        label: "Phantom",
        isLinked: true,
      },
    ]);

    assert.equal(result.length, 2);
    assert.deepEqual(result[0], {
      address: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
      network: "solana",
      label: "Embedded",
      isLinked: false,
    });
    assert.deepEqual(result[1], {
      address: "9xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
      network: "solana",
      label: "Phantom",
      isLinked: true,
    });
  });

  it("treats Solana addresses as case-sensitive", () => {
    const result = dedupeWallets([
      { address: "AbCdEf123", network: "solana", label: "Embedded" },
      { address: "abcdef123", network: "solana", label: "Linked", isLinked: true },
    ]);

    assert.equal(result.length, 2);
  });

  it("deduplicates Arc/EVM (0x...) wallets case-insensitively and preserves first label and casing", () => {
    const result = dedupeWallets([
      {
        address: "0xAbCdEf1234567890aBcDeF1234567890AbCdEf12",
        network: "arc",
        label: "Embedded",
        isLinked: false,
      },
      {
        address: "0xabcdef1234567890abcdef1234567890abcdef12",
        network: "arc",
        label: "Linked",
        isLinked: true,
      },
      {
        address: "0xABCDEF1234567890ABCDEF1234567890ABCDEF12",
        network: "arc",
        label: "MetaMask",
        isLinked: true,
      },
    ]);

    assert.equal(result.length, 1);
    assert.deepEqual(result[0], {
      address: "0xAbCdEf1234567890aBcDeF1234567890AbCdEf12",
      network: "arc",
      label: "Embedded",
      isLinked: false,
    });
  });

  it("ignores entries with missing, null, or blank addresses and defaults labels", () => {
    const result = dedupeWallets([
      { address: undefined, network: "solana", label: "Embedded" },
      { address: null, network: "arc", label: "Embedded" },
      { address: "   ", network: "solana", label: "Linked", isLinked: true },
      { address: "  0xAbC123  ", network: "arc" },
      { address: "SolAddr123", network: "solana", isLinked: true },
    ]);

    assert.equal(result.length, 2);
    assert.deepEqual(result[0], {
      address: "0xAbC123",
      network: "arc",
      label: "Embedded",
      isLinked: false,
    });
    assert.deepEqual(result[1], {
      address: "SolAddr123",
      network: "solana",
      label: "Linked",
      isLinked: true,
    });
  });
});

describe("parsePendingUsdcAmount", () => {
  it("converts 6-decimal native string and numeric amounts to USDC", () => {
    assert.equal(parsePendingUsdcAmount("500000000"), 500);
    assert.equal(parsePendingUsdcAmount(1250000), 1.25);
    assert.equal(parsePendingUsdcAmount("0"), 0);
    assert.equal(parsePendingUsdcAmount(0), 0);
  });

  it("returns 0 for null, undefined, empty string, NaN, and non-finite inputs", () => {
    assert.equal(parsePendingUsdcAmount(null), 0);
    assert.equal(parsePendingUsdcAmount(undefined), 0);
    assert.equal(parsePendingUsdcAmount(""), 0);
    assert.equal(parsePendingUsdcAmount("   "), 0);
    assert.equal(parsePendingUsdcAmount("NaN"), 0);
    assert.equal(parsePendingUsdcAmount(Number.NaN), 0);
    assert.equal(parsePendingUsdcAmount(Number.POSITIVE_INFINITY), 0);
    assert.equal(parsePendingUsdcAmount("not-a-number"), 0);
  });

  it("clamps negative native amounts to 0", () => {
    assert.equal(parsePendingUsdcAmount(-5000000), 0);
    assert.equal(parsePendingUsdcAmount("-2500000"), 0);
  });
});

describe("computePortfolioSummary", () => {
  it("aggregates cash, savings (including pending withdrawals), US stocks, African markets, and total", () => {
    const summary = computePortfolioSummary({
      solanaCashUsd: 120.5,
      arcCashUsd: 79.5,
      standardSavingsUsd: 1000,
      shieldedSavingsUsd: 500.25,
      pendingWithdrawalUsd: 250.75,
      usStocksUsd: 340.5,
      africanMarketsUsd: 159.5,
    });

    assert.deepEqual(summary, {
      cashUsd: 200,
      solanaCashUsd: 120.5,
      arcCashUsd: 79.5,
      savingsUsd: 1751,
      standardSavingsUsd: 1000,
      shieldedSavingsUsd: 500.25,
      pendingWithdrawalUsd: 250.75,
      usStocksUsd: 340.5,
      africanMarketsUsd: 159.5,
      totalUsd: 2451,
    });
  });

  it("handles undefined, NaN, and non-finite buckets safely as 0", () => {
    const summary = computePortfolioSummary({
      solanaCashUsd: 50,
      arcCashUsd: Number.NaN,
      standardSavingsUsd: undefined,
      shieldedSavingsUsd: Number.POSITIVE_INFINITY,
      pendingWithdrawalUsd: 25,
      usStocksUsd: Number.NaN,
      africanMarketsUsd: undefined,
    });

    assert.deepEqual(summary, {
      cashUsd: 50,
      solanaCashUsd: 50,
      arcCashUsd: 0,
      savingsUsd: 25,
      standardSavingsUsd: 0,
      shieldedSavingsUsd: 0,
      pendingWithdrawalUsd: 25,
      usStocksUsd: 0,
      africanMarketsUsd: 0,
      totalUsd: 75,
    });
  });

  it("returns all zeroes when given an empty object", () => {
    const summary = computePortfolioSummary({});
    assert.equal(summary.cashUsd, 0);
    assert.equal(summary.savingsUsd, 0);
    assert.equal(summary.usStocksUsd, 0);
    assert.equal(summary.africanMarketsUsd, 0);
    assert.equal(summary.totalUsd, 0);
  });

  it("clamps negative bucket values to 0 so totals never go negative", () => {
    const summary = computePortfolioSummary({
      solanaCashUsd: -100,
      arcCashUsd: 25,
      standardSavingsUsd: -50,
      shieldedSavingsUsd: 10,
      pendingWithdrawalUsd: -5,
      usStocksUsd: -200,
      africanMarketsUsd: -1,
    });

    assert.deepEqual(summary, {
      cashUsd: 25,
      solanaCashUsd: 0,
      arcCashUsd: 25,
      savingsUsd: 10,
      standardSavingsUsd: 0,
      shieldedSavingsUsd: 10,
      pendingWithdrawalUsd: 0,
      usStocksUsd: 0,
      africanMarketsUsd: 0,
      totalUsd: 35,
    });
  });
});

describe("filterActivityCategory", () => {
  it("returns true for 'all' regardless of item category", () => {
    assert.equal(filterActivityCategory("trades", "all"), true);
    assert.equal(filterActivityCategory("savings", "all"), true);
    assert.equal(filterActivityCategory("transfers", "all"), true);
    assert.equal(filterActivityCategory("bank", "all"), true);
  });

  it("returns true only on exact match for specific categories", () => {
    assert.equal(filterActivityCategory("trades", "trades"), true);
    assert.equal(filterActivityCategory("trades", "savings"), false);
    assert.equal(filterActivityCategory("savings", "savings"), true);
    assert.equal(filterActivityCategory("savings", "transfers"), false);
    assert.equal(filterActivityCategory("transfers", "transfers"), true);
    assert.equal(filterActivityCategory("transfers", "bank"), false);
    assert.equal(filterActivityCategory("bank", "bank"), true);
    assert.equal(filterActivityCategory("bank", "trades"), false);
  });
});
