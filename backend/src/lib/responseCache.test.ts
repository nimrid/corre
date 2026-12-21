import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { Request, Response } from "express";
import { cacheResponse, invalidateCache } from "./responseCache.js";

function createMockExpressRes() {
  const headers = new Map<string, string>();
  const res = {
    statusCode: 200,
    sentBody: undefined as unknown,
    sentVia: "" as "json" | "send" | "",
    headers,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    setHeader(name: string, value: string) {
      headers.set(name.toLowerCase(), value);
      return this;
    },
    getHeader(name: string) {
      return headers.get(name.toLowerCase());
    },
    json(body: unknown) {
      this.sentVia = "json";
      this.sentBody = body;
      return this;
    },
    send(body?: unknown) {
      this.sentVia = "send";
      this.sentBody = body;
      return this;
    },
  };
  return res as unknown as Response & typeof res;
}

describe("cacheResponse middleware", () => {
  beforeEach(() => {
    invalidateCache("/test/");
  });

  it("caches res.json responses and serves HIT on subsequent GETs", () => {
    const mw = cacheResponse(60_000);
    const req = { method: "GET", originalUrl: "/test/json-item" } as Request;

    const res1 = createMockExpressRes();
    let handlerCalls = 0;
    mw(req, res1, () => {
      handlerCalls++;
      res1.json({ ok: true, n: 1 });
    });
    assert.equal(handlerCalls, 1);
    assert.equal(res1.headers.get("x-cache"), "MISS");
    assert.deepEqual(res1.sentBody, { ok: true, n: 1 });

    const res2 = createMockExpressRes();
    mw(req, res2, () => {
      handlerCalls++;
      res2.json({ ok: true, n: 2 });
    });
    assert.equal(handlerCalls, 1);
    assert.equal(res2.headers.get("x-cache"), "HIT");
    assert.deepEqual(res2.sentBody, { ok: true, n: 1 });
  });

  it("caches res.send Buffer/string responses and preserves Content-Type", () => {
    const mw = cacheResponse(60_000);
    const req = { method: "GET", originalUrl: "/test/logo/AAPL" } as Request;
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

    const res1 = createMockExpressRes();
    let calls = 0;
    mw(req, res1, () => {
      calls++;
      res1.setHeader("Content-Type", "image/png");
      res1.send(pngBytes);
    });
    assert.equal(calls, 1);
    assert.equal(res1.headers.get("x-cache"), "MISS");

    const res2 = createMockExpressRes();
    mw(req, res2, () => {
      calls++;
    });
    assert.equal(calls, 1);
    assert.equal(res2.headers.get("x-cache"), "HIT");
    assert.equal(res2.headers.get("content-type"), "image/png");
    assert.equal(res2.sentVia, "send");
    assert.deepEqual(res2.sentBody, pngBytes);
  });

  it("does not cache non-2xx responses and honors invalidateCache", () => {
    const mw = cacheResponse(60_000);
    const errReq = { method: "GET", originalUrl: "/test/error-502" } as Request;

    const errRes1 = createMockExpressRes();
    let errCalls = 0;
    mw(errReq, errRes1, () => {
      errCalls++;
      errRes1.status(502).json({ error: "bad gateway" });
    });
    const errRes2 = createMockExpressRes();
    mw(errReq, errRes2, () => {
      errCalls++;
      errRes2.status(200).json({ recovered: true });
    });
    assert.equal(errCalls, 2);

    // Now it's cached as 200; invalidating prefix clears it
    invalidateCache("/test/");
    const errRes3 = createMockExpressRes();
    mw(errReq, errRes3, () => {
      errCalls++;
      errRes3.status(200).json({ fresh: true });
    });
    assert.equal(errCalls, 3);
    assert.deepEqual(errRes3.sentBody, { fresh: true });
  });
});

