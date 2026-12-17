import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeSafeSendMax,
  formatReferralName,
  parseRampQueryParams,
  parseSendWalletParams,
  truncateAddress,
} from "./moneyMovementHelpers.ts";

describe("parseSendWalletParams", () => {
  it("parses Solana address, amount, and token without forcing network when omitted", () => {
    assert.deepEqual(
      parseSendWalletParams(
        "?address=So11111111111111111111111111111111111111112&amount=25.5&token=USDC",
      ),
      {
        network: null,
        token: "USDC",
        address: "So11111111111111111111111111111111111111112",
        amount: "25.5",
      },
    );
  });

  it("infers arc network and USDC token when given an EVM 0x address", () => {
    assert.deepEqual(
      parseSendWalletParams(
        "?address=0x1234567890abcdef1234567890abcdef12345678&amount=10",
      ),
      {
        network: "arc",
        token: "USDC",
        address: "0x1234567890abcdef1234567890abcdef12345678",
        amount: "10",
      },
    );
  });

  it("normalizes network case-insensitively and forces USDC on arc even if token=SOL", () => {
    assert.deepEqual(parseSendWalletParams("?network=ARC&token=SOL&amount=5"), {
      network: "arc",
      token: "USDC",
      address: null,
      amount: "5",
    });

    assert.deepEqual(
      parseSendWalletParams("?network=Solana&token=sol&amount=%201.25%20"),
      {
        network: "solana",
        token: "SOL",
        address: null,
        amount: "1.25",
      },
    );
  });

  it("rejects negative, zero, non-numeric, Infinity amounts and invalid tokens/networks", () => {
    assert.deepEqual(parseSendWalletParams("?amount=-10&token=INVALID"), {
      network: null,
      token: null,
      address: null,
      amount: null,
    });
    assert.deepEqual(parseSendWalletParams("?amount=abc"), {
      network: null,
      token: null,
      address: null,
      amount: null,
    });
    assert.deepEqual(parseSendWalletParams("?amount=0&network=eth"), {
      network: null,
      token: null,
      address: null,
      amount: null,
    });
    assert.deepEqual(parseSendWalletParams("?amount=Infinity"), {
      network: null,
      token: null,
      address: null,
      amount: null,
    });
    assert.deepEqual(parseSendWalletParams(""), {
      network: null,
      token: null,
      address: null,
      amount: null,
    });
  });
});

describe("parseRampQueryParams", () => {
  it("parses valid network and positive amount query params", () => {
    assert.deepEqual(parseRampQueryParams("?network=arc&amount=50000"), {
      network: "arc",
      amount: "50000",
    });
    assert.deepEqual(parseRampQueryParams("?network=SOLANA&amount=100.5"), {
      network: "solana",
      amount: "100.5",
    });
    assert.deepEqual(parseRampQueryParams("?amount=12.5"), {
      network: null,
      amount: "12.5",
    });
  });

  it("returns null fields for invalid network, negative, Infinity, or empty params", () => {
    assert.deepEqual(parseRampQueryParams("?network=invalid&amount=-5"), {
      network: null,
      amount: null,
    });
    assert.deepEqual(parseRampQueryParams("?amount=Infinity"), {
      network: null,
      amount: null,
    });
    assert.deepEqual(parseRampQueryParams("?amount=0"), {
      network: null,
      amount: null,
    });
    assert.deepEqual(parseRampQueryParams(""), {
      network: null,
      amount: null,
    });
  });
});

describe("computeSafeSendMax", () => {
  it("floors Solana USDC to 6 decimals with zero reserve and never exceeds balance", () => {
    assert.equal(
      computeSafeSendMax(10.1234567, { gasReserve: 0, maxDecimals: 6 }),
      "10.123456",
    );
    assert.equal(
      computeSafeSendMax(10.1234569, { gasReserve: 0, maxDecimals: 6 }),
      "10.123456",
    );
  });

  it("subtracts Solana SOL gas reserve and floors to 4 decimals", () => {
    assert.equal(
      computeSafeSendMax(1.5, { gasReserve: 0.005, maxDecimals: 4 }),
      "1.495",
    );
    assert.equal(
      computeSafeSendMax(0.004, { gasReserve: 0.005, maxDecimals: 4 }),
      "",
    );
    assert.equal(
      computeSafeSendMax(0.005, { gasReserve: 0.005, maxDecimals: 4 }),
      "",
    );
  });

  it("subtracts Arc USDC gas reserve and strips trailing zeroes", () => {
    assert.equal(
      computeSafeSendMax(10.001, { gasReserve: 0.001, maxDecimals: 4 }),
      "10",
    );
    assert.equal(
      computeSafeSendMax(0.001, { gasReserve: 0.001, maxDecimals: 4 }),
      "",
    );
  });

  it("avoids IEEE-754 drift on decimal inputs", () => {
    assert.equal(
      computeSafeSendMax(1.15, { gasReserve: 0, maxDecimals: 2 }),
      "1.15",
    );
    assert.equal(
      computeSafeSendMax(0.3, { gasReserve: 0.1, maxDecimals: 4 }),
      "0.2",
    );
  });

  it("returns empty string for null, undefined, NaN, Infinity, negative, or zero balances", () => {
    assert.equal(computeSafeSendMax(null), "");
    assert.equal(computeSafeSendMax(undefined), "");
    assert.equal(computeSafeSendMax(Number.NaN), "");
    assert.equal(computeSafeSendMax(Number.POSITIVE_INFINITY), "");
    assert.equal(computeSafeSendMax(-5), "");
    assert.equal(computeSafeSendMax(0), "");
    assert.equal(
      computeSafeSendMax(0.0000009, { gasReserve: 0, maxDecimals: 6 }),
      "",
    );
  });
});

describe("formatReferralName", () => {
  it("replaces Fren/fren with Friend and falls back for blank values", () => {
    assert.equal(formatReferralName("Fren I"), "Friend I");
    assert.equal(formatReferralName("fren 2"), "Friend 2");
    assert.equal(formatReferralName("Alice"), "Alice");
    assert.equal(formatReferralName(""), "Invited friend");
    assert.equal(formatReferralName("   "), "Invited friend");
    assert.equal(formatReferralName(null), "Invited friend");
    assert.equal(formatReferralName(undefined), "Invited friend");
  });
});

describe("truncateAddress", () => {
  it("truncates long addresses and keeps short strings verbatim", () => {
    assert.equal(
      truncateAddress("0x1234567890abcdef1234567890abcdef12345678"),
      "0x1234...5678",
    );
    assert.equal(truncateAddress("abc"), "abc");
    assert.equal(truncateAddress("  abc  "), "abc");
    assert.equal(truncateAddress(null), "");
    assert.equal(truncateAddress(undefined), "");
    assert.equal(truncateAddress("  "), "");
  });
});
