import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import OpenAI from "openai";
import { numerologistPrompt } from "./prompt.js";
import { listPublicBlocks, getBlock, upsertBlock } from "./blocks.js";
import adminAuth from "./adminAuth.js";
import { validateInput, validateOutput, SAFE_REFUSAL } from "./guardrail.js";
import { checkEntitlement } from "./entitlement.js";
import { build as buildPrompt } from "./promptBuilder.js";

const PORT = process.env.PORT || 8787;
const MODEL = process.env.OPENAI_MODEL || "gpt-4o-mini";

// Comma-separated list of allowed web origins. Native apps (Capacitor) send
// no/!browser origin, so requests with no Origin header are allowed too.
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

if (!process.env.OPENAI_API_KEY) {
  console.error("Missing OPENAI_API_KEY in environment. See backend/.env");
  process.exit(1);
}

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

const app = express();
app.set("trust proxy", 1);
app.use(helmet());
app.use(express.json({ limit: "256kb" }));

app.use(
  cors({
    origin(origin, cb) {
      // Allow native app (no origin), a "*" wildcard, an empty allow-list, or
      // whitelisted web origins.
      if (
        !origin ||
        ALLOWED_ORIGINS.length === 0 ||
        ALLOWED_ORIGINS.includes("*") ||
        ALLOWED_ORIGINS.includes(origin)
      ) {
        return cb(null, true);
      }
      cb(new Error("Not allowed by CORS"));
    },
  })
);

const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20, // 20 requests / minute / IP
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Please slow down and try again." },
});

app.get("/health", (_req, res) =>
  res.json({
    ok: true,
    uptime: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  })
);

// Public, read-only block catalog. Returns enabled blocks sorted for display
// with promptFragment omitted. Never mutates the store.
app.get("/api/blocks", limiter, (_req, res) => {
  res.json({ blocks: listPublicBlocks() });
});

// Admin-only block configuration writes. Guarded by the admin auth middleware
// and kept on /api/admin/* so the public catalog route can never mutate state.
// POST upserts a full block; PATCH merges a partial change into an existing one.
app.post("/api/admin/blocks", adminAuth, (req, res) => {
  const result = upsertBlock(req.body || {});
  if (!result.ok) {
    return res.status(400).json({ error: result.message, field: result.field });
  }
  res.json({ ok: true });
});

app.patch("/api/admin/blocks/:id", adminAuth, (req, res) => {
  const existing = getBlock(req.params.id);
  if (!existing) {
    return res.status(404).json({ error: "Unknown block" });
  }

  const merged = { ...existing, ...(req.body || {}), id: existing.id };
  const result = upsertBlock(merged);
  if (!result.ok) {
    return res.status(400).json({ error: result.message, field: result.field });
  }
  res.json({ ok: true });
});

// Scoped block reading. Orchestrates the guardrail lifecycle server-side in a
// fixed order: validate input -> resolve block -> entitlement -> build prompt ->
// OpenAI (30s timeout) -> validate output. Client text never alters the prompt.
app.post("/api/block", limiter, async (req, res) => {
  const body = req.body || {};

  // Step 1: structural + safety validation.
  const input = validateInput(body);
  if (!input.ok) {
    return res.status(422).json({ error: input.message });
  }

  // Step 2: resolve block from the trusted store.
  const block = getBlock(body.blockId);
  if (!block || block.enabled === false) {
    return res.status(404).json({ error: "Unknown block" });
  }

  // Step 3: entitlement gating (after input validation, before prompt build).
  const ent = checkEntitlement(block);
  if (!ent.granted) {
    return res.status(403).json({ error: "This block is locked", gated: true });
  }

  // Step 4: build the scoped prompt (system text is server-only).
  const messages = buildPrompt(block, body.profile, input.value);

  // Step 5: call the model with a 30s timeout. Preserve submitted input on failure.
  let reply;
  try {
    const completion = await Promise.race([
      openai.chat.completions.create({ model: MODEL, temperature: 0.7, messages }),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("OpenAI timeout")), 30000)
      ),
    ]);
    reply = completion.choices[0]?.message?.content ?? "";
  } catch (err) {
    console.error("OpenAI error:", err?.message);
    return res.status(502).json({ error: "The numerology service is busy." });
  }

  // Step 6: validate output before returning (safe refusal still 200).
  const out = validateOutput(reply, block);
  res.json({ reply: out.value, blockId: out.blockId });
});

app.post("/api/chat", limiter, async (req, res) => {
  const { messages } = req.body || {};

  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: "Invalid request." });
  }
  if (messages.length > 40) {
    return res.status(400).json({ error: "Conversation too long." });
  }

  // Keep only well-formed user/assistant text turns.
  const safeMessages = messages
    .filter(
      (m) =>
        m &&
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string" &&
        m.content.length <= 4000
    )
    .map((m) => ({ role: m.role, content: m.content }));

  if (safeMessages.length === 0) {
    return res.status(400).json({ error: "Invalid messages." });
  }

  try {
    const completion = await openai.chat.completions.create({
      model: MODEL,
      temperature: 0.7,
      messages: [
        { role: "system", content: numerologistPrompt },
        ...safeMessages,
      ],
    });

    const reply = completion.choices[0]?.message?.content ?? "";
    res.json({ reply });
  } catch (err) {
    console.error("OpenAI error:", err?.message);
    res.status(502).json({ error: "The numerology service is busy. Please try again." });
  }
});

// Skip starting the HTTP server and keep-alive timer under test, where the app
// is imported directly (e.g. via supertest). Production behavior is unchanged.
if (process.env.NODE_ENV !== "test") {
  app.listen(PORT, () => {
    console.log(`Numerologist AI backend running on http://localhost:${PORT}`);
  });

  // Keep-alive: many free hosts idle/sleep an instance after inactivity. When
  // SELF_URL is set, the server pings its own /health on an interval so it stays
  // warm. This complements (not replaces) the external GitHub Actions cron, which
  // is the reliable wake-up mechanism if the host fully suspends the process.
  const SELF_URL = process.env.SELF_URL;
  const KEEP_ALIVE_MS = Number(process.env.KEEP_ALIVE_MS || 14 * 60 * 1000);
  if (SELF_URL) {
    setInterval(() => {
      fetch(`${SELF_URL.replace(/\/$/, "")}/health`).catch(() => {});
    }, KEEP_ALIVE_MS);
  }
}

// Exported for integration tests: the express app (mounted with supertest) and
// the OpenAI instance (whose chat.completions.create is mocked per test case).
export { app, openai };
