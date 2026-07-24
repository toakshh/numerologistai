import { test } from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";

import { build, buildGuardSystemText } from "../promptBuilder.js";

// Property 1: Topic scoping.
// Validates: Requirements 6.5
//
// For every assembled prompt, the system message includes the selected block's
// scope instruction directing the model to answer only that block's topic and
// to decline content outside it. We assert the system message contains the
// block's guardrail preamble verbatim, that the preamble names the block title,
// and that it carries an "answer only" + "decline" directive.

// Non-empty prompt fragment so build() never aborts assembly.
const nonEmptyText = fc.string({ minLength: 1, maxLength: 80 }).filter((s) => s.trim() !== "");

// Title used verbatim inside the scope instruction.
const titleArb = fc.string({ minLength: 1, maxLength: 60 }).filter((s) => s.trim() !== "");

const blockArb = fc.record({
  id: fc.stringMatching(/^[a-z0-9-]+$/).filter((s) => s.length > 0),
  title: titleArb,
  promptFragment: nonEmptyText,
});

const optionalField = fc.option(fc.string({ maxLength: 40 }), { nil: undefined });
const profileArb = fc.record({
  fullName: fc.string({ maxLength: 40 }),
  dob: fc.string({ maxLength: 20 }),
  nickname: optionalField,
  gender: optionalField,
  country: optionalField,
  occupation: optionalField,
  relationshipStatus: optionalField,
  focusArea: optionalField,
});

const questionArb = fc.option(fc.string({ maxLength: 200 }), { nil: undefined });

test("every assembled system message includes the block's scope instruction directing the model to answer only that block's topic", () => {
  fc.assert(
    fc.property(blockArb, profileArb, questionArb, (block, profile, question) => {
      const [system] = build(block, profile, question);
      const scope = buildGuardSystemText(block);

      // The message at index 0 is the system message.
      assert.equal(system.role, "system");

      // The system message contains the scope instruction verbatim.
      assert.ok(system.content.includes(scope));

      // The scope instruction names the block's topic and carries an
      // "answer only" + "decline" directive.
      assert.ok(scope.includes(block.title));
      assert.match(scope, /answer only/i);
      assert.match(scope, /decline/i);
    })
  );
});
