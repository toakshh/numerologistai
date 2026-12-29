// Settings and counters the admin console controls. Cached briefly in memory.

import { z } from "zod";
import { config } from "./config.js";
import { modelRef } from "./brain/providers.js";
import { collection } from "./db.js";

export const settingsSchema = z.object({
  chatEnabled: z.boolean(),
  guestsAllowed: z.boolean(),
  shieldUp: z.boolean(),
  reuseResults: z.boolean(),
  notice: z.string().max(200),
  chatModel: modelRef,
  readingModel: modelRef,
  notesModel: modelRef,
  backupModel: modelRef,
  palmModel: modelRef,
  palmCheckModel: modelRef,
  palmEnabled: z.boolean(),
  guestPalm: z.number().int().min(0).max(20),
  memberPalm: z.number().int().min(0).max(50),
  effort: z.enum(["none", "low", "medium", "high"]),
  verbosity: z.enum(["low", "medium", "high"]),
  guestChat: z.number().int().min(0).max(500),
  memberChat: z.number().int().min(0).max(1000),
  guestReading: z.number().int().min(0).max(50),
  memberReading: z.number().int().min(0).max(100),
  noticeRate: z.number().int().min(60).max(60_000),
  dailyTokenCap: z.number().int().min(0).max(1_000_000_000),
  eraseClosedAfterDays: z.number().int().min(0).max(3650),
}).strict();

const DEFAULTS = {
  chatEnabled: true, guestsAllowed: true, shieldUp: false, reuseResults: true, notice: "",
  chatModel: config.chatModel, readingModel: config.readingModel, notesModel: config.notesModel, backupModel: config.backupModel, palmModel: config.palmModel, palmCheckModel: config.palmCheckModel, palmEnabled: true, guestPalm: 2, memberPalm: 4, effort: "low", verbosity: "low",
  guestChat: 12, memberChat: 40, guestReading: 1, memberReading: 5, noticeRate: 3000, dailyTokenCap: 5_000_000, eraseClosedAfterDays: 0,
};

let cache = null;
export async function getSettings() {
  if (cache && cache.until > Date.now()) return cache.value;
  const doc = await collection("settings").findOne({ id: "app" });
  // Unknown fields from older versions are ignored.
  const saved = Object.fromEntries(Object.entries(doc ?? {}).filter(([k]) => k in DEFAULTS));
  cache = { value: { ...DEFAULTS, ...saved }, until: Date.now() + 15_000 };
  return cache.value;
}
export async function saveSettings(patch) {
  const next = settingsSchema.parse({ ...(await getSettings()), ...patch });
  await collection("settings").updateOne({ id: "app" }, { $set: next }, { upsert: true });
  cache = null;
  return next;
}
export const resetSettingsCache = () => { cache = null; };

export const utcDay = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
export const nextReset = () => Date.parse(`${utcDay(Date.now() + 864e5)}T00:00:00Z`);

/** Daily counters. Keys must not contain dots. Failures never break a request. */
export async function metric(inc) {
  const day = utcDay();
  await collection("metrics").bump({ id: day }, { $inc: inc }).catch((e) => console.error("metric", e.message));
}
export async function countTokens(model, usage) {
  const m = model.replaceAll(".", "_").replaceAll("/", "~").replaceAll("$", "_");
  await metric({ tokens: usage.input + usage.output, [`models.${m}.input`]: usage.input - usage.cached, [`models.${m}.cached`]: usage.cached, [`models.${m}.output`]: usage.output });
}
export async function overBudget() {
  const { dailyTokenCap } = await getSettings();
  if (!dailyTokenCap) return false;
  return ((await collection("metrics").findOne({ id: utcDay() }))?.tokens ?? 0) >= dailyTokenCap;
}

/** Safety events hold a category and a one-way user key. Never the words. */
export async function safetyEvent(type, userKey) {
  await collection("events").insertOne({ type, userKey, at: Date.now() }).catch(() => {});
  await metric({ [`safety.${type}`]: 1 });
}

const LIMIT = { chat: ["guestChat", "memberChat"], reading: ["guestReading", "memberReading"], palm: ["guestPalm", "memberPalm"] };
export async function allowance(user, kind) {
  const s = await getSettings();
  return s[LIMIT[kind][user.guest ? 0 : 1]];
}
/** Guests are counted by device, so reinstalling the app doesn't start the day again. */
const bucket = (user) => `${user.guest && user.device ? `d:${user.device}` : user.id}:${utcDay()}`;
/** Counts first and gives back if over, so parallel requests can't slip past. */
export async function spend(user, kind) {
  const limit = await allowance(user, kind);
  const doc = await collection("usage").bump({ id: bucket(user) }, { $inc: { [kind]: 1 }, $set: { at: Date.now(), userId: user.id } });
  if (doc[kind] > limit) {
    await refund(user, kind);
    return { ok: false, left: 0, limit };
  }
  return { ok: true, left: limit - doc[kind], limit };
}
export const refund = (user, kind) => collection("usage").updateOne({ id: bucket(user) }, { $inc: { [kind]: -1 } });
export async function remaining(user) {
  const doc = await collection("usage").findOne({ id: bucket(user) });
  const [chat, reading] = await Promise.all([allowance(user, "chat"), allowance(user, "reading")]);
  return { chat: Math.max(0, chat - (doc?.chat ?? 0)), reading: Math.max(0, reading - (doc?.reading ?? 0)), resetsAt: nextReset() };
}
