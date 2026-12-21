import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import type { Request, Response, NextFunction } from "express";
import { requireAdmin } from "./adminAuth.js";

function createMockRes() {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return res as unknown as Response & { statusCode: number; body: unknown };
}

describe("requireAdmin", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.ADMIN_API_KEY;
    delete process.env.ADMIN_PRIVY_USER_IDS;
    process.env.NODE_ENV = "test";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("fails closed with 503 in production when no admin auth is configured", async () => {
    process.env.NODE_ENV = "production";
    const req = { headers: {} } as Request;
    const res = createMockRes();
    let nextCalled = false;
    const next: NextFunction = () => {
      nextCalled = true;
    };

    await requireAdmin(req, res, next);
    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 503);
  });

  it("allows access in non-production when ADMIN_API_KEY is unset", async () => {
    const req = { headers: {} } as Request;
    const res = createMockRes();
    let nextCalled = false;
    await requireAdmin(req, res, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, true);
  });

  it("reads ADMIN_API_KEY lazily and enforces constant-time equality", async () => {
    process.env.ADMIN_API_KEY = "super-secret-admin-key";

    // Wrong key (same length)
    const badReq1 = { headers: { "x-admin-key": "super-secret-admin-keX" } } as unknown as Request;
    const badRes1 = createMockRes();
    let next1 = false;
    await requireAdmin(badReq1, badRes1, () => {
      next1 = true;
    });
    assert.equal(next1, false);
    assert.equal(badRes1.statusCode, 401);

    // Wrong key (different length)
    const badReq2 = { headers: { "x-admin-key": "short" } } as unknown as Request;
    const badRes2 = createMockRes();
    let next2 = false;
    await requireAdmin(badReq2, badRes2, () => {
      next2 = true;
    });
    assert.equal(next2, false);
    assert.equal(badRes2.statusCode, 401);

    // Exact match
    const goodReq = { headers: { "x-admin-key": "super-secret-admin-key" } } as unknown as Request;
    const goodRes = createMockRes();
    let next3 = false;
    await requireAdmin(goodReq, goodRes, () => {
      next3 = true;
    });
    assert.equal(next3, true);
  });
});

