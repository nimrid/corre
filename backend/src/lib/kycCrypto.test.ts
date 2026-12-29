import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { encryptKycId, decryptKycId, hashKycId } from "./kycCrypto.js";

describe("kycCrypto", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.NODE_ENV = "test";
    process.env.KYC_ENCRYPTION_KEY = "a".repeat(64);
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("encrypts and decrypts government IDs with unique random IVs", () => {
    const bvn = "22123456789";
    const enc1 = encryptKycId(bvn);
    const enc2 = encryptKycId(bvn);

    assert.notEqual(enc1, enc2);
    assert.ok(enc1.startsWith("v1:"));
    assert.ok(!enc1.includes(bvn));
    assert.equal(decryptKycId(enc1), bvn);
    assert.equal(decryptKycId(enc2), bvn);
  });

  it("rejects tampered ciphertexts via GCM auth tag", () => {
    const enc = encryptKycId("12345678901");
    const parts = enc.split(":");
    const tampered = `${parts[0]}:${parts[1]}:${parts[2]}:${Buffer.from("tampered").toString("base64")}`;
    assert.throws(() => decryptKycId(tampered));
  });

  it("produces deterministic hashes per (country, idType, idNumber)", () => {
    const h1 = hashKycId("NG", "BVN", "22123456789");
    const h2 = hashKycId("ng", "bvn", " 22123456789 ");
    const h3 = hashKycId("NG", "NIN", "22123456789");
    assert.equal(h1, h2);
    assert.notEqual(h1, h3);
  });

  it("fails closed in production when KYC_ENCRYPTION_KEY is missing", () => {
    process.env.NODE_ENV = "production";
    delete process.env.KYC_ENCRYPTION_KEY;
    assert.throws(() => encryptKycId("22123456789"), /KYC_ENCRYPTION_KEY is required/);
  });
});

