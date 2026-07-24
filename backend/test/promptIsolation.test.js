import { test } from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";

import { build } from "../promptBuilder.js";

// Property 7: Prompt isolation.
// Validates: Requirements 6.2
//
// The system message assembled server-side must contain NONE of the client-
// supplied text (profile field values and the optional question). Client text
// only ever lands in the user turn.
//
// To keep the check robust, every generated client value is prefixed with a
// unique sentinel ("ZZQ" + random alphanumerics) so it can never accidentally
// coincide with the static system text (core context, prompt fragment, or guard
// preamble). The block's title/promptFragment are fixed and sentinel-free.

const SENTINEL = "ZZQ";

// Distinctive client-supplied value: sentinel prefix + random alphanumerics.
const clientValue = fc
  .stringMatching(/^[a-z0-9]+$/, { minLength: 1, maxLength: 24 })
  .map((s) => SENTINEL + s);

// A fixed, valid block with non-empty title + promptFragment, free of the sentinel.
const block = {
  id: "career",
  title: "Career and Vocation",
  promptFragment: "Focus on career, vocation, and professional path guidance.",
};

const profileArb = fc.record({
  fullName: clientValue,
  dob: clientValue,
  nickname: clientValue,
  gender: clientValue,
  country: clientValue,
  occupation: clientValue,
  relationshipStatus: clientValue,
  focusArea: clientValue,
});

test("the system message contains none of the client-supplied profile values or question", () => {
  fc.assert(
    fc.property(profileArb, fc.option(clientValue, { nil: undefined }), (profile, question) => {
      const [system, user] = build(block, profile, question);

      const clientTexts = Object.values(profile);
      if (question !== undefined) clientTexts.push(question);

      for (const text of clientTexts) {
        // (a) the system message leaks no client text.
        assert.equal(system.content.includes(text), false);
        // (b) sanity: the client text was actually routed into the user turn.
        assert.equal(user.content.includes(text), true);
      }
    })
  );
});
