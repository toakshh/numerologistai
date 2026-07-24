import { test } from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";

import { validateBlockConfig } from "../blocks.js";

// Property 4: Free/paid invariant.
// Validates: Requirements 4.1, 4.2
//
// validateBlockConfig also checks id pattern and order, so the arbitraries below
// generate VALID ids (^[a-z0-9-]+$, <=64 chars) and VALID order (0..999999) to
// isolate the tier/price/currency rules under test.

const validId = fc
  .stringMatching(/^[a-z0-9-]+$/, { minLength: 1, maxLength: 64 })
  .filter((s) => s.length >= 1 && s.length <= 64);

const validOrder = fc.integer({ min: 0, max: 999999 });
const validCurrency = fc.constantFrom("USD", "EUR", "GBP", "INR", "JPY", "CAD", "AUD");
const validPaidPrice = fc.integer({ min: 1, max: 999999999 });

test("free tier with price 0 is accepted", () => {
  fc.assert(
    fc.property(validId, validOrder, validCurrency, (id, order, currency) => {
      const result = validateBlockConfig({ id, tier: "free", price: 0, currency, order });
      assert.equal(result.ok, true);
    })
  );
});

test("free tier with a non-zero price is rejected on the price field", () => {
  fc.assert(
    fc.property(
      validId,
      validOrder,
      validCurrency,
      fc.integer().filter((p) => p !== 0),
      (id, order, currency, price) => {
        const result = validateBlockConfig({ id, tier: "free", price, currency, order });
        assert.equal(result.ok, false);
        assert.equal(result.field, "price");
      }
    )
  );
});

test("paid tier with a valid price and currency is accepted", () => {
  fc.assert(
    fc.property(validId, validOrder, validPaidPrice, validCurrency, (id, order, price, currency) => {
      const result = validateBlockConfig({ id, tier: "paid", price, currency, order });
      assert.equal(result.ok, true);
    })
  );
});

test("paid tier with an out-of-range or non-integer price is rejected", () => {
  const badPrice = fc.oneof(
    fc.integer({ max: 0 }), // <= 0
    fc.integer({ min: 1000000000 }), // > 999,999,999
    fc.double({ min: 1, max: 999999999, noInteger: true }) // non-integer
  );
  fc.assert(
    fc.property(validId, validOrder, badPrice, validCurrency, (id, order, price, currency) => {
      const result = validateBlockConfig({ id, tier: "paid", price, currency, order });
      assert.equal(result.ok, false);
      assert.equal(result.field, "price");
    })
  );
});

test("paid tier with an invalid currency is rejected on the currency field", () => {
  const badCurrency = fc
    .string()
    .filter((c) => !/^[A-Z]{3}$/.test(c));
  fc.assert(
    fc.property(validId, validOrder, validPaidPrice, badCurrency, (id, order, price, currency) => {
      const result = validateBlockConfig({ id, tier: "paid", price, currency, order });
      assert.equal(result.ok, false);
      assert.equal(result.field, "currency");
    })
  );
});

test("free <=> price 0 equivalence holds for every accepted config", () => {
  const anyTier = fc.constantFrom("free", "paid");
  const anyPrice = fc.oneof(fc.constant(0), validPaidPrice, fc.integer());
  fc.assert(
    fc.property(validId, validOrder, anyTier, anyPrice, validCurrency, (id, order, tier, price, currency) => {
      const result = validateBlockConfig({ id, tier, price, currency, order });
      if (result.ok) {
        // tier === "free"  <=>  price === 0
        assert.equal(tier === "free", price === 0);
      }
    })
  );
});
