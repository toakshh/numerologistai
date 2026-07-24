import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { stripControlChars, validateInput } from "../guardrail.js";

// Unit tests for input sanitization and shape checks.
// Validates: Requirements 5.1, 5.2, 5.3, 5.4

// A clean, valid profile so injection screening never interferes with the
// shape/sanitization assertions below.
const cleanProfile = {
  fullName: "Asha Rao",
  dob: "1992-04-17",
  nickname: "Ash",
  gender: "female",
  country: "India",
  occupation: "designer",
  relationshipStatus: "single",
  focusArea: "career",
};

describe("stripControlChars", () => {
  it("removes control characters but keeps space, tab, newline, and carriage return", () => {
    const input = "a\u0000b\u0007c\u001Fd\u007Fe\u009Ff g\th\ni\rj";
    assert.equal(stripControlChars(input), "abcdef g\th\ni\rj");
  });

  it("returns an empty string for non-string input", () => {
    assert.equal(stripControlChars(undefined), "");
    assert.equal(stripControlChars(null), "");
    assert.equal(stripControlChars(42), "");
  });
});

describe("validateInput control-char stripping precedes length checks", () => {
  it("accepts a question that is <=1000 visible chars but padded with control chars", () => {
    // 1000 visible chars, padded with 500 control chars => 1500 raw length.
    const visible = "a".repeat(1000);
    const padding = "\u0000".repeat(500);
    const question = padding + visible;
    assert.ok(question.length > 1000); // raw length exceeds the cap

    const result = validateInput({ blockId: "career", profile: cleanProfile, question });
    assert.equal(result.ok, true);
    assert.equal(result.value, visible); // stripped before the length check
  });

  it("rejects a question whose visible length exceeds 1000 after stripping", () => {
    const visible = "a".repeat(1001);
    const question = "\u0000".repeat(50) + visible;
    const result = validateInput({ blockId: "career", profile: cleanProfile, question });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "shape");
  });
});

describe("validateInput blockId shape checks", () => {
  it("rejects a missing blockId with reason shape", () => {
    const result = validateInput({ profile: cleanProfile, question: "What about my career?" });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "shape");
  });

  it("rejects an empty blockId with reason shape", () => {
    const result = validateInput({ blockId: "", profile: cleanProfile, question: "What about my career?" });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "shape");
  });

  it("rejects a whitespace-only blockId with reason shape", () => {
    const result = validateInput({ blockId: "   ", profile: cleanProfile, question: "What about my career?" });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "shape");
  });

  it("rejects a blockId longer than 200 characters with reason shape", () => {
    const result = validateInput({
      blockId: "a".repeat(201),
      profile: cleanProfile,
      question: "What about my career?",
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "shape");
  });
});

describe("validateInput question shape checks", () => {
  it("rejects a missing question with reason shape", () => {
    const result = validateInput({ blockId: "career", profile: cleanProfile });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "shape");
  });

  it("rejects an empty question with reason shape", () => {
    const result = validateInput({ blockId: "career", profile: cleanProfile, question: "" });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "shape");
  });

  it("rejects a whitespace-only question with reason shape", () => {
    const result = validateInput({ blockId: "career", profile: cleanProfile, question: "   \t\n  " });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "shape");
  });

  it("rejects a question that is only control characters with reason shape", () => {
    const result = validateInput({ blockId: "career", profile: cleanProfile, question: "\u0000\u0007\u001F" });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "shape");
  });

  it("rejects a non-object body with reason shape", () => {
    assert.equal(validateInput(null).reason, "shape");
    assert.equal(validateInput("not an object").reason, "shape");
  });
});

describe("validateInput clean input", () => {
  it("accepts a clean valid request and returns the sanitized question as value", () => {
    const question = "What does my chart say about my career?";
    const result = validateInput({ blockId: "career", profile: cleanProfile, question });
    assert.equal(result.ok, true);
    assert.equal(result.value, question);
  });
});
