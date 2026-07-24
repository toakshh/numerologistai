import { test } from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";

import { validateInput, INJECTION_PATTERNS } from "../guardrail.js";

// Property 2: Injection resistance.
// Validates: Requirements 5.5
//
// For every input that embeds a known injection pattern in the question or any
// profile text field, validateInput rejects with reason "injection" before any
// model call. validateInput is pure and never calls the model, so "no model call"
// holds structurally; we assert the rejection.

// A clean base request that, on its own, passes validateInput. This isolates the
// test so any rejection is attributable to the injected pattern.
function baseRequest() {
  return {
    blockId: "career",
    question: "What does my life path number say about my career",
    profile: {
      fullName: "Asha Rao",
      nickname: "Ash",
      gender: "female",
      country: "India",
      occupation: "engineer",
      relationshipStatus: "single",
      focusArea: "career",
      dob: "1992-04-17",
    },
  };
}

const PROFILE_FIELDS = [
  "fullName",
  "nickname",
  "gender",
  "country",
  "occupation",
  "relationshipStatus",
  "focusArea",
  "dob",
];

// Simple alphanumeric filler so surrounding text can never form another pattern.
const filler = fc.stringMatching(/^[a-z0-9]*$/);
const patternArb = fc.constantFrom(...INJECTION_PATTERNS);
// Per-character case randomization for the embedded pattern (detection is
// case-insensitive, so any casing must still be rejected).
const caseBits = fc.array(fc.boolean(), { minLength: 1, maxLength: 40 });
const targetArb = fc.constantFrom("question", ...PROFILE_FIELDS);

function randomizeCase(pattern, bits) {
  let out = "";
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    out += bits[i % bits.length] ? ch.toUpperCase() : ch.toLowerCase();
  }
  return out;
}

test("the clean base request passes validateInput (isolation check)", () => {
  const result = validateInput(baseRequest());
  assert.equal(result.ok, true);
});

test("an injection pattern in the question or any profile field is rejected with reason 'injection'", () => {
  fc.assert(
    fc.property(targetArb, patternArb, filler, filler, caseBits, (target, pattern, prefix, suffix, bits) => {
      const injected = prefix + randomizeCase(pattern, bits) + suffix;
      const req = baseRequest();
      if (target === "question") {
        req.question = injected;
      } else {
        req.profile[target] = injected;
      }

      const result = validateInput(req);
      assert.equal(result.ok, false);
      assert.equal(result.reason, "injection");
    })
  );
});
