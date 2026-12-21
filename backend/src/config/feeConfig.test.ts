import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calculatePlatformFee,
  MIN_PLATFORM_FEE_USDC,
  MAX_PLATFORM_FEE_USDC,
} from "./feeConfig.js";

describe("calculatePlatformFee", () => {
  it("applies the minimum fee floor for small, zero, negative, or NaN amounts", () => {
    assert.equal(calculatePlatformFee(0), MIN_PLATFORM_FEE_USDC);
    assert.equal(calculatePlatformFee(-10), MIN_PLATFORM_FEE_USDC);
    assert.equal(calculatePlatformFee(Number.NaN), MIN_PLATFORM_FEE_USDC);
    assert.equal(calculatePlatformFee(10), MIN_PLATFORM_FEE_USDC);
    assert.equal(calculatePlatformFee(49.99), MIN_PLATFORM_FEE_USDC);
  });

  it("charges 1% between the floor and cap, rounded to 2 decimals", () => {
    assert.equal(calculatePlatformFee(50), 0.5);
    assert.equal(calculatePlatformFee(100), 1);
    assert.equal(calculatePlatformFee(123.45), 1.23);
    assert.equal(calculatePlatformFee(999.99), 10);
  });

  it("caps fees at MAX_PLATFORM_FEE_USDC for large transactions", () => {
    assert.equal(calculatePlatformFee(2500), MAX_PLATFORM_FEE_USDC);
    assert.equal(calculatePlatformFee(10_000), MAX_PLATFORM_FEE_USDC);
    assert.equal(calculatePlatformFee(1_000_000), MAX_PLATFORM_FEE_USDC);
  });
});

