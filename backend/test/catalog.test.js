import { test, after } from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";

import { listPublicBlocks, setCatalog, getCatalog } from "../blocks.js";

// Property 3: Server-authoritative config.
// Validates: Requirements 2.1, 2.3
//
// The public catalog response must equal the store's enabled set, be sorted
// ascending by `order` with ties broken by ascending `id`, and never expose the
// server-only `promptFragment` field.
//
// setCatalog persists to backend/blocks.json, so we snapshot the real catalog
// before the test and restore it afterwards to leave the store file untouched.

const original = getCatalog().map((b) => ({ ...b }));

after(() => {
  setCatalog(original);
});

// A single random block config: valid unique id space, varied enabled flag,
// random order, and a promptFragment that must be stripped from public output.
const blockArb = fc.record({
  id: fc.stringMatching(/^[a-z0-9-]+$/, { minLength: 1, maxLength: 20 }),
  title: fc.string(),
  description: fc.string(),
  icon: fc.constantFrom("TrendingUp", "Gem", "Heart", "Wallet"),
  tier: fc.constant("free"),
  price: fc.constant(0),
  currency: fc.constant("USD"),
  order: fc.integer({ min: 0, max: 999999 }),
  enabled: fc.boolean(),
  promptFragment: fc.string({ minLength: 1 }),
});

// Unique ids per catalog.
const catalogArb = fc.uniqueArray(blockArb, {
  selector: (b) => b.id,
  maxLength: 12,
});

test("public catalog equals the enabled set, is ordered, and omits promptFragment", () => {
  fc.assert(
    fc.property(catalogArb, (generated) => {
      setCatalog(generated.map((b) => ({ ...b })));

      const pub = listPublicBlocks();

      // Expected: enabled blocks only, sorted by order then id ascending.
      const expectedIds = generated
        .filter((b) => b.enabled === true)
        .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .map((b) => b.id);

      // (a) ids equal exactly the enabled set AND (b) in the correct order.
      assert.deepEqual(
        pub.map((b) => b.id),
        expectedIds
      );

      // (b) result is sorted ascending by order then id (independent check).
      for (let i = 1; i < pub.length; i++) {
        const prev = pub[i - 1];
        const cur = pub[i];
        const ordered = prev.order < cur.order || (prev.order === cur.order && prev.id <= cur.id);
        assert.equal(ordered, true);
      }

      // (c) no public entry exposes promptFragment.
      for (const entry of pub) {
        assert.equal(Object.prototype.hasOwnProperty.call(entry, "promptFragment"), false);
      }
    })
  );
});
