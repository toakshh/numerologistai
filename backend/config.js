// Environment, checked once at startup. Production refuses to boot half-configured.

import dotenv from "dotenv";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Tests never see your real settings.
if (process.env.NODE_ENV !== "test") dotenv.config({ quiet: true });

export const ROOT = path.dirname(fileURLToPath(import.meta.url));
const env = process.env;
// Render marks its servers, so one there is never treated as development by accident.
export const isProd = env.NODE_ENV === "production" || (env.RENDER === "true" && env.NODE_ENV !== "test");
export const isTest = env.NODE_ENV === "test";
export const DATA_DIR = path.join(ROOT, ".data");

// Android and iOS webviews send these as their Origin.
const NATIVE_ORIGINS = ["https://localhost", "capacitor://localhost"];
const webOrigins = (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter((s) => s && s !== "*");
const devOrigins = isProd ? [] : ["http://localhost:3000", "http://127.0.0.1:3000"];

/** 32-byte key for encrypting personal data at rest. Generated and kept locally in development. */
function dataKey() {
  if (env.DATA_KEY) {
    const key = Buffer.from(env.DATA_KEY, "base64");
    if (key.length !== 32) throw new Error("DATA_KEY must be 32 bytes, base64 encoded. Generate one with: openssl rand -base64 32");
    return key;
  }
  if (isProd) return null;
  if (isTest) return crypto.createHash("sha256").update("test").digest();
  const file = path.join(DATA_DIR, "dev.key");
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString("base64"), { mode: 0o600 });
  return Buffer.from(fs.readFileSync(file, "utf8"), "base64");
}

/** The key Firebase gives a server, as JSON, as base64, or as the path of the downloaded file. Render keeps secret files in /etc/secrets. */
function firebase() {
  const raw = (env.FIREBASE_SERVICE_ACCOUNT || "").trim();
  if (!raw) return null;
  try {
    const text = raw.startsWith("{") ? raw : /\.json$/i.test(raw) ? fs.readFileSync([path.resolve(ROOT, raw), path.join("/etc/secrets", path.basename(raw))].find((f) => fs.existsSync(f)) ?? raw, "utf8") : Buffer.from(raw, "base64").toString("utf8");
    const { project_id: project, client_email: email, private_key: key } = JSON.parse(text);
    if (!project || !email || !key) throw new Error("fields are missing");
    return { project, email, key: key.replaceAll("\\n", "\n") };
  } catch (e) { console.warn(`FIREBASE_SERVICE_ACCOUNT can't be read (${e.code ?? "not a service account key"}). Push notifications are off.`); return null; }
}

export const config = {
  port: Number(env.PORT || 8787),
  // Starting choices, written "provider/model". The admin console can change them at any time.
  chatModel: env.AI_CHAT_MODEL || `openai/${env.OPENAI_MODEL || "gpt-5.5"}`,
  readingModel: env.AI_READING_MODEL || env.AI_CHAT_MODEL || `openai/${env.OPENAI_MODEL || "gpt-5.5"}`,
  notesModel: env.AI_NOTES_MODEL || "openai/gpt-6-luna",
  palmModel: env.AI_PALM_MODEL || "openai/gpt-6.2-sol",
  palmCheckModel: env.AI_PALM_CHECK_MODEL || "openai/gpt-6.1-terra",
  backupModel: env.AI_BACKUP_MODEL || "openai/gpt-6.1-terra",
  mongoUri: env.MONGODB_URI || "",
  mongoDb: env.MONGODB_DB || "numerologist_v2",
  origins: [...NATIVE_ORIGINS, ...devOrigins, ...webOrigins],
  trustProxy: env.TRUST_PROXY ? Number(env.TRUST_PROXY) : null, // null: worked out, see address.js
  // The web client ID comes first: Android and the web both use it. Add an iOS client ID after a comma.
  googleClientIds: (env.GOOGLE_CLIENT_IDS || "").split(",").map((x) => x.trim()).filter(Boolean),
  // Either one address, SMTP_URL, or the three values an email service shows you.
  smtp: env.SMTP_URL || (env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS ? { host: env.SMTP_HOST.trim(), port: Number(env.SMTP_PORT || 587), secure: Number(env.SMTP_PORT) === 465, requireTLS: Number(env.SMTP_PORT) !== 465, auth: { user: env.SMTP_USER.trim(), pass: env.SMTP_PASS.trim() } } : null),
  mailFrom: env.MAIL_FROM || "Numerologist AI <no-reply@numerologistai.app>",
  selfUrl: (env.SELF_URL || env.RENDER_EXTERNAL_URL || "").replace(/\/$/, ""),
  // A stand-in for the model, for working on the interface without a key.
  aiStub: !isProd && (env.AI_STUB === "1" || isTest),
  dataKey: dataKey(),
  firebase: firebase(),
};

export function assertReady() {
  const missing = [];
  if (isProd && !config.mongoUri) missing.push("MONGODB_URI");
  if (isProd && !config.dataKey) missing.push("DATA_KEY");
  if (isProd && !webOrigins.length) console.warn("ALLOWED_ORIGINS is empty: only the native apps can call this API.");
  if (!config.aiStub && !Object.keys(env).some((k) => /^(OPENAI|ANTHROPIC|GEMINI|DEEPSEEK|ZAI|NVIDIA|OPENROUTER|OLLAMA|CUSTOM_AI)_API_KEY$/.test(k) && env[k])) console.warn("No AI key in the environment. Add one in the admin console, under AI.");
  if (isProd && !config.googleClientIds.length) console.warn("GOOGLE_CLIENT_IDS is empty: Google sign-in is off.");
  if (isProd && !config.firebase) console.warn("FIREBASE_SERVICE_ACCOUNT is empty: notifications only appear inside the app.");
  if (isProd && !config.smtp) console.warn("No email service is set: email sign-up and password resets are off.");
  if (missing.length) {
    console.error(`Missing in environment: ${missing.join(", ")}. See backend/.env.example`);
    process.exit(1);
  }
}
