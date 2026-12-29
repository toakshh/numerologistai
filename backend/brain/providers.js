// Every AI service the platform can use. Anything that speaks the OpenAI chat
// format works through "custom", so new services need no code.

import { z } from "zod";
import { isProd } from "../config.js";
import { open, seal } from "../crypto.js";
import { collection } from "../db.js";

/** `speaks` picks the adapter: OpenAI Responses, Anthropic Messages, or OpenAI-style chat. `page` is where its keys are made. */
export const PROVIDERS = {
  openai: { name: "OpenAI", page: "https://platform.openai.com/api-keys", speaks: "responses", env: "OPENAI_API_KEY" },
  anthropic: { name: "Anthropic (Claude)", page: "https://platform.claude.com/settings/keys", speaks: "anthropic", env: "ANTHROPIC_API_KEY" },
  gemini: { name: "Google Gemini", page: "https://aistudio.google.com/apikey", speaks: "chat", env: "GEMINI_API_KEY", url: "https://generativelanguage.googleapis.com/v1beta/openai/" },
  deepseek: { name: "DeepSeek", page: "https://platform.deepseek.com/api_keys", speaks: "chat", env: "DEEPSEEK_API_KEY", url: "https://api.deepseek.com" },
  glm: { name: "GLM (Z.ai)", page: "https://z.ai/manage-apikey/apikey-list", speaks: "chat", env: "ZAI_API_KEY", url: "https://api.z.ai/api/paas/v4/" },
  nvidia: { name: "NVIDIA NIM", page: "https://build.nvidia.com/settings/api-keys", speaks: "chat", env: "NVIDIA_API_KEY", url: "https://integrate.api.nvidia.com/v1" },
  openrouter: { name: "OpenRouter (hundreds of models)", page: "https://openrouter.ai/keys", speaks: "chat", env: "OPENROUTER_API_KEY", url: "https://openrouter.ai/api/v1" },
  ollama: { name: "Your own server (Ollama, vLLM, LM Studio)", speaks: "chat", env: "OLLAMA_API_KEY", url: "http://localhost:11434/v1", keyless: true, ownUrl: true },
  custom: { name: "Another OpenAI-compatible service", speaks: "chat", env: "CUSTOM_AI_API_KEY", url: "", ownUrl: true },
};

/** A model is written "provider/model". Model names may contain slashes of their own. */
export const modelRef = z.string().trim().regex(/^[a-z]+\/[\w.:@+/-]{1,120}$/, "Write it as provider/model.").refine((r) => r.split("/")[0] in PROVIDERS, "Unknown provider.");
export const split = (ref) => { const i = ref.indexOf("/"); return { provider: ref.slice(0, i), model: ref.slice(i + 1) }; };

/** Keeps a typed address from pointing the server at itself or at cloud metadata. */
export const aiUrl = z.string().trim().max(300).refine((s) => {
  let u;
  try { u = new URL(s); } catch { return false; }
  if (u.username || u.password || !["http:", "https:"].includes(u.protocol)) return false;
  const h = u.hostname.toLowerCase();
  if (/^169\.254\.|^0\.|metadata\.|^\[?fe80:|^\[?fd00:ec2/.test(h)) return false;
  const inside = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])/.test(h) || !h.includes(".");
  if (inside) return !isProd || process.env.ALLOW_LOCAL_AI === "1";
  return u.protocol === "https:";
}, "Use an https address. Private addresses need ALLOW_LOCAL_AI=1 on the server.");

let cache = null;
async function saved() {
  if (cache && cache.until > Date.now()) return cache.rows;
  const rows = new Map((await collection("providers").find()).map((p) => [p.id, p]));
  cache = { rows, until: Date.now() + 15_000 };
  return rows;
}

/**
 * A key saved in the console wins over the environment. A key from the
 * environment is never sent to an address typed in the console, or someone who
 * got into the console could have it delivered to themselves.
 */
const envKey = (p, row) => (p.ownUrl && row?.url ? "" : process.env[p.env] || "");
/** Everything needed to call a provider. */
export async function connection(id) {
  const p = PROVIDERS[id];
  if (!p) throw new Error(`Unknown provider ${id}`);
  const row = (await saved()).get(id);
  const c = { id, ...p, key: row?.sealed ? open(row.sealed, `provider:${id}`) : envKey(p, row), url: row?.url || p.url, version: row?.at ?? 0 };
  return row?.cloud && row.cloud.last4 === c.key.slice(-4) ? { ...c, ...cloudGemini(row.cloud.project) } : c;
}
/**
 * Google serves Gemini in two places: AI Studio, and Google Cloud (Vertex AI).
 * A key works in one of them only. Google Cloud's address holds the project's
 * number, wants the key in its own header, and puts "google/" before each model.
 */
const cloudGemini = (project) => ({ cloud: true, url: `https://aiplatform.googleapis.com/v1/projects/${project}/locations/global/endpoints/openapi`, prefix: "google/", keyHeader: "x-goog-api-key" });
/** Notes that the saved Gemini key is a Google Cloud one, found out by checkKey. */
export async function noteCloud(id, project) {
  const { key } = await connection(id);
  await collection("providers").updateOne({ id }, { $set: { cloud: { project, last4: key.slice(-4) } } }, { upsert: true });
  cache = null;
}
export async function usable(id) {
  const c = await connection(id);
  return Boolean((c.key || c.keyless) && (c.url || c.speaks !== "chat"));
}

/** For the console. Keys are write-only: only the last four characters ever come back. */
export async function describe() {
  const rows = await saved();
  return Object.entries(PROVIDERS).map(([id, p]) => {
    const row = rows.get(id), env = envKey(p, row), last4 = row?.sealed ? row.last4 : env.slice(-4);
    return { id, name: p.name, page: p.page ?? null, check: row?.check && row.check.last4 === last4 ? { ok: row.check.ok, says: row.check.says, at: row.check.at } : null, env: p.env, keyless: Boolean(p.keyless), ownUrl: Boolean(p.ownUrl), url: row?.url || p.url || "", key: row?.sealed ? { from: "saved", last4: row.last4 } : env ? { from: "environment", last4: env.slice(-4) } : null };
  });
}
export async function saveProvider(id, { key, url }) {
  if (!(id in PROVIDERS)) throw new Error("Unknown provider");
  const set = { at: Date.now() }, unset = { check: 1, cloud: 1 };
  // A saved key belongs to the address it was typed for. A new address needs it typed again.
  if (url !== undefined && !key && url !== ((await saved()).get(id)?.url || PROVIDERS[id].url)) Object.assign(unset, { sealed: 1, last4: 1 });
  if (key) Object.assign(set, { sealed: seal(key, `provider:${id}`), last4: key.slice(-4) });
  if (url !== undefined) set.url = url;
  await collection("providers").updateOne({ id }, { $set: set, $unset: unset }, { upsert: true });
  cache = null;
}
/** Remembers whether the key worked, and which key that was. */
export async function noteCheck(id, { ok, says }) {
  const { key } = await connection(id), check = { ok, says, at: Date.now(), last4: key.slice(-4) };
  await collection("providers").updateOne({ id }, { $set: { check } }, { upsert: true });
  cache = null;
  return { ok, says };
}
export async function forgetKey(id) {
  await collection("providers").updateOne({ id }, { $unset: { sealed: 1, last4: 1, check: 1, cloud: 1 }, $set: { at: Date.now() } });
  cache = null;
}
export const resetProviders = () => { cache = null; };
