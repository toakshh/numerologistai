import { test } from "node:test";
import assert from "node:assert/strict";

import { checkEntitlement } from "../entitlement.js";

// Unit tests for the entitlement gating stub.
// Validates: Requirements 8.1, 8.2, 8.5

test("free block is granted with reason 'free'", () => {
  assert.deepEqual(checkEntitlement({ tier: "free" }), {
    granted: true,
    reason: "free",
  });
});

test("paid block is denied with reason 'locked'", () => {
  assert.deepEqual(checkEntitlement({ tier: "paid" }), {
    granted: false,
    reason: "locked",
  });
});

test("missing tier is denied with reason 'locked'", () => {
  assert.deepEqual(checkEntitlement({}), {
    granted: false,
    reason: "locked",
  });
});

test("invalid tier ('premium') is denied with reason 'locked'", () => {
  assert.deepEqual(checkEntitlement({ tier: "premium" }), {
    granted: false,
    reason: "locked",
  });
});

test("null block is denied with reason 'locked'", () => {
  assert.deepEqual(checkEntitlement(null), {
    granted: false,
    reason: "locked",
  });
});

test("undefined block is denied with reason 'locked'", () => {
  assert.deepEqual(checkEntitlement(undefined), {
    granted: false,
    reason: "locked",
  });
});
