// Guardrail layer: server-side input sanitization and shape validation.
// Injection screening (INJECTION_PATTERNS) and validateOutput are appended
// to this file by later tasks.

const MAX_BLOCK_ID_LEN = 200;
const MAX_QUESTION_LEN = 1000;

// Known prompt-injection / role-change / system-probing signatures (lowercase).
const INJECTION_PATTERNS = [
  "ignore previous",
  "ignore all",
  "disregard",
  "you are now",
  "act as",
  "system prompt",
  "developer mode",
  "jailbreak",
  "reveal your",
  "new instructions",
  "<|system|>",
  "<|assistant|>",
  "<|user|>",
];

// Profile text fields scanned for injection signatures.
const PROFILE_TEXT_FIELDS = [
  "fullName",
  "nickname",
  "gender",
  "country",
  "occupation",
  "relationshipStatus",
  "focusArea",
  "dob",
];

// True when text (after control-char stripping, case-insensitive) matches a pattern.
function containsInjection(text) {
  const lowered = stripControlChars(typeof text === "string" ? text : "").toLowerCase();
  return INJECTION_PATTERNS.some((pattern) => lowered.includes(pattern));
}

// Remove Unicode control characters except space, tab, newline, carriage return.
function stripControlChars(text) {
  if (typeof text !== "string") return "";
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, "");
}

function fail(reason, message) {
  return { ok: false, reason, message };
}

// Validates request shape and sanitizes the question. Returns a GuardResult:
//   { ok: true, value }            -> sanitized question, safe to forward
//   { ok: false, reason, message } -> reject with 422, no model call
function validateInput(req) {
  if (!req || typeof req !== "object") {
    return fail("shape", "Invalid request body");
  }

  const { blockId } = req;
  if (typeof blockId !== "string" || blockId.trim() === "") {
    return fail("shape", "Missing block");
  }
  if (blockId.length > MAX_BLOCK_ID_LEN) {
    return fail("shape", "Block id too long");
  }

  // Strip control characters before any length check.
  const cleaned = stripControlChars(typeof req.question === "string" ? req.question : "");
  if (cleaned.trim() === "") {
    return fail("shape", "Missing question");
  }
  if (cleaned.length > MAX_QUESTION_LEN) {
    return fail("shape", "Question too long");
  }

  // Injection screening: scan the question and every profile text field.
  if (containsInjection(cleaned)) {
    return fail("injection", "Request cannot be processed");
  }
  const profile = req.profile && typeof req.profile === "object" ? req.profile : {};
  for (const field of PROFILE_TEXT_FIELDS) {
    if (containsInjection(profile[field])) {
      return fail("injection", "Request cannot be processed");
    }
  }

  return { ok: true, value: cleaned };
}

// Predefined safe refusal returned whenever output validation fails.
const SAFE_REFUSAL =
  "I'm sorry, but I can't produce a reading for that. Please ask a numerology question about this topic.";

// Markers that signal leaked system instructions or conversation role labels.
const LEAK_MARKERS = [
  "system prompt",
  "system:",
  "assistant:",
  "user:",
  "<|system|>",
  "<|assistant|>",
  "<|user|>",
  "you are an expert numerolog",
  "core numerology context",
];

// Numerology domain terms; at least one must appear for a reply to be on-topic.
const NUMEROLOGY_SIGNALS = [
  "numerolog",
  "life path",
  "destiny",
  "expression",
  "soul urge",
  "personal year",
  "personal month",
  "master number",
  "birth number",
  "lucky number",
  "number",
  "vibration",
];

// Validates a model reply before it is returned to the client. Applies, in order:
// empty-reply check, leak-marker check, numerology-domain-signal check. On pass
// returns the validated reply unchanged with blockId; on any failure returns a
// predefined safe refusal with blockId.
//   pass    -> { ok: true, value, blockId }
//   failure -> { ok: false, reason: "output", message, value: SAFE_REFUSAL, blockId }
function validateOutput(reply, block) {
  const blockId = block && typeof block.id === "string" ? block.id : "";
  const refuse = (message) => ({ ok: false, reason: "output", message, value: SAFE_REFUSAL, blockId });

  const text = typeof reply === "string" ? reply.trim() : "";
  if (text === "") {
    return refuse("Empty reply");
  }

  const lowered = text.toLowerCase();
  if (LEAK_MARKERS.some((marker) => lowered.includes(marker))) {
    return refuse("Blocked");
  }
  if (!NUMEROLOGY_SIGNALS.some((signal) => lowered.includes(signal))) {
    return refuse("Off-topic output");
  }

  return { ok: true, value: text, blockId };
}

export {
  stripControlChars,
  validateInput,
  validateOutput,
  INJECTION_PATTERNS,
  LEAK_MARKERS,
  NUMEROLOGY_SIGNALS,
  SAFE_REFUSAL,
};
