import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import adminAuth from "../adminAuth.js";
import { upsertBlock, getCatalog, setCatalog, getBlock } from "../blocks.js";

// Minimal Express-style req/res mocks for unit-testing the middleware directly.
function makeReq(headers = {}) {
  // Headers are looked up via req.get(name), case-insensitive like Express.
  const lower = {};
  for (const [k, v] of Object.entries(headers)) lower[k.toLowerCase()] = v;
  return { get: (name) => lower[name.toLowerCase()] };
}

function makeRes() {
  const res = { statusCode: null, body: null };
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (payload) => {
    res.body = payload;
    return res;
  };
  return res;
}

// ---- adminAuth middleware (Requirements 3.1 auth path, 3.2) ----

const ORIGINAL_SECRET = process.env.ADMIN_SECRET;

before(() => {
  process.env.ADMIN_SECRET = "test-secret-key";
});

after(() => {
  if (ORIGINAL_SECRET === undefined) delete process.env.ADMIN_SECRET;
  else process.env.ADMIN_SECRET = ORIGINAL_SECRET;
});

test("valid admin key calls next() and does not respond (Req 3.1)", () => {
  const req = makeReq({ "x-admin-key": "test-secret-key" });
  const res = makeRes();
  let nextCalled = false;

  adminAuth(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.equal(res.statusCode, null);
});

test("missing admin key is rejected with 401 and next() not called (Req 3.2)", () => {
  const req = makeReq({});
  const res = makeRes();
  let nextCalled = false;

  adminAuth(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
  assert.ok(res.body && typeof res.body.error === "string");
});

test("wrong admin key is rejected with 401 and next() not called (Req 3.2)", () => {
  const req = makeReq({ "x-admin-key": "wrong-key" });
  const res = makeRes();
  let nextCalled = false;

  adminAuth(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
});

// ---- upsertBlock validation + persistence (Requirements 3.1, 3.3) ----
//
// upsertBlock persists to blocks.json via setCatalog, so snapshot and restore
// the original catalog around these tests.

let catalogSnapshot;

before(() => {
  catalogSnapshot = getCatalog().map((b) => ({ ...b }));
});

beforeEach(() => {
  // Reset to a clean copy of the original catalog before each persistence test.
  setCatalog(catalogSnapshot.map((b) => ({ ...b })));
});

after(() => {
  // Restore the original catalog and persisted file.
  setCatalog(catalogSnapshot.map((b) => ({ ...b })));
});

test("valid payload persists the block (Req 3.1)", () => {
  const before = getCatalog().length;
  const block = {
    id: "test-block",
    title: "Test Block",
    description: "A test block.",
    icon: "Star",
    tier: "free",
    price: 0,
    currency: "USD",
    order: 99,
    enabled: true,
    promptFragment: "Scope: test only.",
  };

  const result = upsertBlock(block);

  assert.equal(result.ok, true);
  assert.equal(getCatalog().length, before + 1);
  const stored = getBlock("test-block");
  assert.ok(stored);
  assert.equal(stored.title, "Test Block");
});

test("malformed payload returns a validation error and leaves the store unchanged (Req 3.3)", () => {
  const snapshot = JSON.stringify(getCatalog());

  // Invalid id (uppercase + space) violates ^[a-z0-9-]+$.
  const result = upsertBlock({
    id: "Bad Id",
    title: "Bad",
    description: "x",
    icon: "Star",
    tier: "free",
    price: 0,
    currency: "USD",
    order: 0,
    enabled: true,
    promptFragment: "Scope: test.",
  });

  assert.equal(result.ok, false);
  assert.equal(result.field, "id");
  assert.equal(JSON.stringify(getCatalog()), snapshot);
});

test("free tier with non-zero price is rejected and store unchanged (Req 3.3)", () => {
  const snapshot = JSON.stringify(getCatalog());

  const result = upsertBlock({
    id: "bad-price",
    title: "Bad Price",
    description: "x",
    icon: "Star",
    tier: "free",
    price: 500,
    currency: "USD",
    order: 0,
    enabled: true,
    promptFragment: "Scope: test.",
  });

  assert.equal(result.ok, false);
  assert.equal(result.field, "price");
  assert.equal(JSON.stringify(getCatalog()), snapshot);
});
