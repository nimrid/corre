import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  UpsertUserSchema,
  CreateTransactionSchema,
  CreateSavingsSchema,
  StockTradeSchema,
} from "./index.js";

describe("UpsertUserSchema", () => {
  it("accepts valid user payload with optional privyWalletId", () => {
    const parsed = UpsertUserSchema.safeParse({
      privyUserId: "did:privy:user123",
      email: "user@corre.bond",
      wallets: [
        {
          address: "So11111111111111111111111111111111111111112",
          chainType: "solana",
          isLinked: true,
          privyWalletId: "wlt_abc123",
        },
      ],
    });
    assert.equal(parsed.success, true);
    if (parsed.success) {
      assert.equal(parsed.data.wallets[0].privyWalletId, "wlt_abc123");
    }
  });

  it("rejects invalid chainType or empty privyUserId", () => {
    const badChain = UpsertUserSchema.safeParse({
      privyUserId: "did:privy:user123",
      wallets: [{ address: "0xabc", chainType: "bitcoin" }],
    });
    assert.equal(badChain.success, false);

    const emptyUser = UpsertUserSchema.safeParse({ privyUserId: "" });
    assert.equal(emptyUser.success, false);
  });
});

describe("CreateTransactionSchema", () => {
  const baseTx = {
    privyUserId: "did:privy:user123",
    chainType: "solana",
    assetSymbol: "USDC",
    amount: "25.5",
    direction: "outgoing" as const,
    fromAddress: "FromAddr",
    toAddress: "ToAddr",
  };

  it("accepts valid non-negative numeric amounts", () => {
    assert.equal(CreateTransactionSchema.safeParse(baseTx).success, true);
    assert.equal(
      CreateTransactionSchema.safeParse({ ...baseTx, amount: "0" }).success,
      true,
    );
  });

  it("rejects NaN, Infinity, negative, or non-numeric amount strings", () => {
    for (const bad of ["NaN", "Infinity", "-5", "abc", ""]) {
      assert.equal(
        CreateTransactionSchema.safeParse({ ...baseTx, amount: bad }).success,
        false,
        `expected "${bad}" to be rejected`,
      );
    }
  });
});

describe("CreateSavingsSchema", () => {
  const baseSavings = {
    privyUserId: "did:privy:user123",
    vaultType: "regular" as const,
    direction: "deposit" as const,
    usdcAmount: "100",
  };

  it("accepts strictly positive amounts and valid vault types", () => {
    assert.equal(CreateSavingsSchema.safeParse(baseSavings).success, true);
  });

  it("rejects zero or negative usdcAmount", () => {
    assert.equal(
      CreateSavingsSchema.safeParse({ ...baseSavings, usdcAmount: "0" }).success,
      false,
    );
    assert.equal(
      CreateSavingsSchema.safeParse({ ...baseSavings, usdcAmount: "-1" }).success,
      false,
    );
  });
});

describe("StockTradeSchema", () => {
  it("accepts valid stock trade and rejects non-positive usdcAmount", () => {
    const valid = StockTradeSchema.safeParse({
      privyUserId: "did:privy:user123",
      stockMint: "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp",
      usdcAmount: "50.25",
    });
    assert.equal(valid.success, true);

    const zero = StockTradeSchema.safeParse({
      privyUserId: "did:privy:user123",
      stockMint: "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp",
      usdcAmount: "0",
    });
    assert.equal(zero.success, false);
  });
});

