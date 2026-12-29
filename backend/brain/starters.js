// Good models to begin with for each provider, so a new key works without anyone
// having to know model names. Checked against each provider's own docs, December
// 2026. When a provider lists a newer version of the same model, that is
// suggested instead, so these don't go stale.

import { attempt } from "./model.js";
import { listModels } from "./adapters.js";
import { PROVIDERS, connection, noteCheck, split, usable } from "./providers.js";
import { config } from "../config.js";
import { getSettings, saveSettings } from "../settings.js";

export const ROLES = ["chatModel", "readingModel", "notesModel", "backupModel", "palmModel", "palmCheckModel"];
/** Best writer, small and cheap, stand-in, and two different ones that can see pictures. */
const set = (best, small, spare, eyes, eyes2) => ({ chatModel: best, readingModel: best, notesModel: small, backupModel: spare, palmModel: eyes, palmCheckModel: eyes2 });
export const STARTERS = {
  openai: set("gpt-5.5", "gpt-6-luna", "gpt-6.1-terra", "gpt-6.2-sol", "gpt-6.1-terra"),
  anthropic: set("claude-opus-5-6", "claude-haiku-5-5", "claude-sonnet-5-6", "claude-opus-5-6", "claude-sonnet-5-6"),
  gemini: set("gemini-4-carbon", "gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-4-carbon", "gemini-3.8-flash"),
  deepseek: set("deepseek-v4-pro", "deepseek-flash", "deepseek-flash", "deepseek-flash", null), // only one of theirs can see
  glm: set("glm-5.4", "glm-5.3-flash", "glm-5.3-flash", "glm-5.4", "glm-5.3-flash"),
  nvidia: set("nvidia/nemotron-3-ultra-550b-a55b", "nvidia/nemotron-3.5-lightning-30b-a3b", "z-ai/glm-5.3-flash", "z-ai/glm-5.3-flash", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning"),
};

const VERSION = /\d{1,3}(?:[.-]\d{1,3}(?!\d))*/;
/** The newest model of the same family that the provider lists, or null if it lists none. */
export function newest(id, live) {
  const at = VERSION.exec(id);
  if (!at) return live.includes(id) ? id : null;
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const family = new RegExp(`^${esc(id.slice(0, at.index))}(${VERSION.source})${esc(id.slice(at.index + at[0].length))}$`);
  const parts = (v) => v.split(/[.-]/).map(Number), later = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0); return 0; };
  return live.map((m) => [m, family.exec(m)?.[1]]).filter(([, v]) => v).sort((a, b) => later(parts(b[1]), parts(a[1])))[0]?.[0] ?? null;
}
/** What to use for each job. `live` is the provider's own list, when it could be read. */
export const suggest = (id, live = null) => Object.fromEntries(Object.entries(STARTERS[id] ?? {}).map(([role, m]) => [role, m && (live?.length ? newest(m, live) : m)]).filter(([, m]) => m));

/** Turns a provider's error into something an admin can act on, without repeating any key. */
export function explain(e, { id = "", model = "" } = {}) {
  const said = `${e?.name ?? ""} ${e?.message ?? ""}`, status = e?.status;
  if (/SERVICE_BLOCKED|method \S+ are blocked/i.test(said)) return "Google says this key isn't allowed to use the Gemini API. Make a new key at aistudio.google.com/apikey and paste it here.";
  if (/leaked/i.test(said)) return "The provider has switched this key off because it was found in public. Make a new one.";
  if (status === 401 || /api key not valid|invalid (api|auth|x-api)[- ]?key|incorrect api key/i.test(said)) return "The key was refused. Check that all of it was copied, then save it again.";
  if (status === 402 || /insufficient|credit balance|no credit/i.test(said)) return "The key is right, but the account has no credit left.";
  if (status === 429) return "The provider says there's no quota or credit left, or too many requests.";
  if (status === 403) return `The provider refused this key. It may not be allowed to use ${id === "gemini" ? "the Gemini API" : "these models"}, or billing isn't set up.`;
  if (status === 404) return model ? `This account can't use ${model}, or it doesn't exist.` : "That model or address wasn't found.";
  if (status) return `The provider answered with an error (${status}).`;
  return /timeout|abort/i.test(said) ? "It took too long to answer." : "Couldn't reach it. Check the address.";
}

/**
 * Asks for one word, since some providers list their models to anyone, whether or
 * not the key is good. Costs a tiny fraction of a cent. Remembers the answer.
 */
export async function checkKey(id) {
  const c = await connection(id);
  if (!c.key && !c.keyless) return { ok: false, says: "Add a key first." };
  if (config.aiStub) return noteCheck(id, { ok: true, says: "" });
  let live = null, trouble = null;
  try { live = await listModels(c); } catch (e) { trouble = e; }
  const model = suggest(id, live).notesModel ?? live?.[0];
  if (!model) return noteCheck(id, { ok: false, says: trouble ? explain(trouble, { id }) : "It answered, but it has no models that can chat." });
  try {
    const word = (async () => { for await (const _ of attempt({ instructions: "Answer with the single word: ok", input: [{ role: "user", content: "ok?" }], tools: false, effort: "low", maxTokens: 200, userKey: "console" }, `${id}/${model}`)); })();
    let late; await Promise.race([word, new Promise((_, no) => { late = setTimeout(() => no(new Error("timeout")), 30_000); })]).finally(() => clearTimeout(late));
    return noteCheck(id, { ok: true, says: "" });
  } catch (e) { return noteCheck(id, { ok: false, says: explain(e, { id, model }) }); }
}

const liveList = async (id) => { try { return await listModels(await connection(id)); } catch { return null; } };
async function put(id, picks, roles) {
  const next = Object.fromEntries(roles.filter((r) => picks[r]).map((r) => [r, `${id}/${picks[r]}`]));
  if (Object.keys(next).length) await saveSettings(next);
  return next;
}
/** Jobs whose provider has no key can't be done at all, so a working new key takes them over. Nothing that works is touched. */
export async function fillGaps(id) {
  const s = await getSettings(), broken = [];
  for (const r of ROLES) if (!(await usable(split(s[r]).provider))) broken.push(r);
  return broken.length ? put(id, suggest(id, await liveList(id)), broken) : {};
}
/** Puts one provider to work: on everything, or only as the stand-in. */
export async function useProvider(id, as) {
  const picks = suggest(id, await liveList(id));
  if (as === "backup") return put(id, picks, ["backupModel"]);
  const { provider } = split((await getSettings()).backupModel), spare = provider !== id && (await usable(provider));
  return put(id, picks, ROLES.filter((r) => r !== "backupModel" || !spare)); // a stand-in from someone else is safer, so it stays
}
export const hasStarters = (id) => id in STARTERS && id in PROVIDERS;
