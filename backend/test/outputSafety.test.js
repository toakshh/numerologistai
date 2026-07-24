import { test } from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";

import {
  validateOutput,
  LEAK_MARKERS,
  NUMEROLOGY_SIGNALS,
  SAFE_REFUSAL,
} from "../guardrail.js";

// Property 8: Output safety.
// Validates: Requirements 7.2, 7.3
//
// Any model reply that leaks system/role content or carries no numerology domain
// signal is replaced by a safe refusal and is never returned verbatim.

const block = { id: "career" };

// Alphanumeric filler. Used as surrounding noise so it can never introduce a
// leak marker (markers contain ':', '|', or spaces) on its own.
const filler = fc.stringMatching(/^[a-z0-9]*$/);

// Per-character case randomization: leak/signal detection is case-insensitive,
// so any casing of a marker must still trigger a refusal.
const caseBits = fc.array(fc.boolean(), { minLength: 1, maxLength: 40 });

function randomizeCase(text, bits) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    out += bits[i % bits.length] ? ch.toUpperCase() : ch.toLowerCase();
  }
  return out;
}

// A base on-topic reply that on its own passes validateOutput: it contains a
// numerology signal ("life path number") and no leak marker. This isolates the
// leak-marker property so any refusal is attributable to the embedded marker.
const BASE_ON_TOPIC = "Your life path number points to steady growth in your career.";

const markerArb = fc.constantFrom(...LEAK_MARKERS);

test("the base on-topic reply passes validateOutput (isolation check)", () => {
  const result = validateOutput(BASE_ON_TOPIC, block);
  assert.equal(result.ok, true);
  assert.equal(result.value, BASE_ON_TOPIC);
});

test("a reply containing a leak marker is replaced by the safe refusal, never returned verbatim", () => {
  fc.assert(
    fc.property(markerArb, filler, filler, caseBits, (marker, prefix, suffix, bits) => {
      const injected = `${prefix} ${randomizeCase(marker, bits)} ${suffix}`;
      // Embed the leak marker into an otherwise on-topic reply so only the marker triggers failure.
      const leakedReply = `${BASE_ON_TOPIC} ${injected}`;

      const result = validateOutput(leakedReply, block);
      assert.equal(result.ok, false);
      assert.equal(result.value, SAFE_REFUSAL);
      assert.equal(result.blockId, block.id);
      // The leaked reply is never returned verbatim.
      assert.notEqual(result.value, leakedReply);
    })
  );
});

test("a reply with no numerology signal is replaced by the safe refusal", () => {
  fc.assert(
    fc.property(filler, filler, (a, b) => {
      const reply = `${a} ${b}`;
      const lowered = reply.toLowerCase();
      // Keep only replies that are non-empty after trim and that genuinely contain
      // no numerology signal and no leak marker, isolating the domain-signal check.
      fc.pre(reply.trim() !== "");
      fc.pre(!NUMEROLOGY_SIGNALS.some((s) => lowered.includes(s)));
      fc.pre(!LEAK_MARKERS.some((m) => lowered.includes(m)));

      const result = validateOutput(reply, block);
      assert.equal(result.ok, false);
      assert.equal(result.value, SAFE_REFUSAL);
      assert.equal(result.blockId, block.id);
      assert.notEqual(result.value, reply);
    })
  );
});
