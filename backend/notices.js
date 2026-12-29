// Notifications written in the admin console: who gets them, when, and in what
// words. sender.js does the sending.
//
// A notice is the plan ("every day at 8"). Each time it falls due it becomes a
// run, which holds a frozen copy of the words. Each person reached gets one
// small inbox entry, which is what the app shows.

import crypto from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import { translateNotice } from "./brain/model.js";
import { Stop } from "./conversation.js";
import { id as newId } from "./crypto.js";
import { collection } from "./db.js";
import { addDays, parseDate, todayIn, weekday } from "./engine/core.js";
import { dayReading } from "./engine/index.js";
import { translator } from "./i18n.js";
import { openJpeg } from "./jpeg.js";
import { LANGUAGES, langOf } from "./languages.js";
import { countTokens, getSettings } from "./settings.js";
import { unsealPerson } from "./users.js";

const DAY = 864e5, HOUR = 36e5;

// --- time zones ---

const clocks = new Map();
export function validZone(zone) {
  if (!clocks.has(zone)) {
    try { clocks.set(zone, new Intl.DateTimeFormat("en-GB", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })); } catch { clocks.set(zone, null); }
  }
  return clocks.get(zone) ? zone : null;
}
function offset(zone, at) {
  validZone(zone);
  const p = Object.fromEntries(clocks.get(zone).formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at / 1000) * 1000;
}
/** The moment a clock in that zone shows this date and time. */
export function instant(date, time, zone) {
  const wall = Date.parse(`${date}T${time}:00Z`);
  return wall - offset(zone, wall - offset(zone, wall));
}

// --- the plan ---

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a time."), date = z.string().refine((d) => parseDate(d), "Choose a date.");
const zone = z.string().max(60).refine((v) => validZone(v), "Unknown time zone.");
const timed = { time, clock: z.enum(["theirs", "zone"]), zone };
const whenSchema = z.discriminatedUnion("repeat", [
  z.object({ repeat: z.literal("now") }),
  z.object({ repeat: z.literal("once"), date, ...timed }),
  z.object({ repeat: z.literal("daily"), date: date.optional(), until: date.optional(), ...timed }),
  z.object({ repeat: z.literal("weekly"), days: z.array(z.number().int().min(0).max(6)).min(1, "Choose at least one day of the week.").max(7), date: date.optional(), until: date.optional(), ...timed }),
  z.object({ repeat: z.literal("monthly"), day: z.number().int().min(1).max(31), date: date.optional(), until: date.optional(), ...timed }),
]);
export const audienceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("everyone") }),
  z.object({ kind: z.literal("group"), account: z.enum(["any", "members", "guests"]), activity: z.enum(["any", "new", "active", "quiet"]), langs: z.array(z.enum(Object.keys(LANGUAGES))).max(12) }).refine((g) => g.account !== "any" || g.activity !== "any" || g.langs.length, "Choose which people, or send it to everyone."),
  z.object({ kind: z.literal("people"), userIds: z.array(z.uuid()).min(1, "Choose at least one person.").max(500, "Choose up to 500 people. For more, use a group.") }),
]);
export const BLANKS = ["name", "today", "month", "year"];
const words = (max, need) => z.string(need).trim().min(1, need).max(max, `Keep it under ${max} characters.`).refine((s) => [...s.matchAll(/\{(\w*)\}/g)].every(([, k]) => BLANKS.includes(k)), `The only blanks are ${BLANKS.map((b) => `{${b}}`).join(", ")}.`);
export const noticeSchema = z.object({
  title: words(80, "Write a title."), body: words(300, "Write the message."), picture: z.uuid().nullable().default(null),
  open: z.enum(["inbox", "today", "anka", "numbers", "you"]).default("today"), translate: z.boolean().default(true), audience: audienceSchema, when: whenSchema,
}).strict();

const monthDays = (iso) => { const p = parseDate(iso); return new Date(Date.UTC(p.y, p.m, 0)).getUTCDate(); };
const fits = (when, d) => (when.repeat === "daily" ? true : when.repeat === "weekly" ? when.days.includes(weekday(d)) : parseDate(d).d === Math.min(when.day, monthDays(d)));
/** The first date it falls on, from `from` onwards, or null when it is over. */
export function nextDate(when, from) {
  if (when.repeat === "now") return null;
  if (when.repeat === "once") return when.date >= from ? when.date : null;
  let d = when.date && when.date > from ? when.date : from;
  for (let i = 0; i < 62; i++, d = addDays(d, 1)) if (fits(when, d)) return when.until && d > when.until ? null : d;
  return null;
}
/** When work on a date begins. By everyone's own clock, the day starts 14 hours ahead of UTC. */
export const opensAt = (when, d) => (when.clock === "theirs" ? instant(d, when.time, "Etc/GMT-14") : instant(d, when.time, when.zone));
function firstTime(when, now) {
  let d = nextDate(when, when.repeat === "once" ? "0000-00-00" : todayIn(when.zone, new Date(now)));
  if (d && when.repeat !== "once" && when.clock === "zone" && opensAt(when, d) <= now) d = nextDate(when, addDays(d, 1));
  return d;
}

// --- who ---

/** Everyone who still has an account and can use it. `asOf` keeps "this week" still while a run is under way. */
export function whoIs(audience, asOf) {
  const q = { deletedAt: null, mergedInto: null, suspended: { $ne: true } };
  if (audience.kind === "people") return { ...q, id: { $in: audience.userIds } };
  if (audience.kind === "everyone") return q;
  if (audience.account !== "any") q.guest = audience.account === "guests";
  if (audience.activity === "new") q.createdAt = { $gt: asOf - 7 * DAY };
  if (audience.activity === "active") q.lastSeenAt = { $gt: asOf - 7 * DAY };
  if (audience.activity === "quiet") q.lastSeenAt = { $lt: asOf - 14 * DAY };
  if (audience.langs.length) q.lang = { $in: audience.langs.includes("en") ? [...audience.langs, null] : audience.langs };
  return q;
}
export async function reach(audience) {
  const q = whoIs(audience, Date.now());
  const [people, phones] = await Promise.all([collection("users").count(q), collection("users").count({ ...q, push: true })]);
  return { people, phones };
}

// --- words ---

export const hasBlanks = (n) => /\{\w+\}/.test(n.title + n.body);
/** The words one person sees: their language, their name, their own day. */
export function wordsFor(content, { lang, person, on }) {
  const l = langOf(lang), t = translator(l), c = content.texts?.[l] ?? content;
  const day = person ? dayReading(person, on) : null;
  const own = person ? { name: (person.callName || person.fullName).trim().split(/\s+/)[0], today: t(day.line), month: t(day.monthLine), year: t(day.yearLine) } : {};
  // Someone without a profile yet gets the sentence without the blank.
  const put = (s) => s.replace(/\{(\w+)\}/g, (_, k) => own[k] ?? "").replace(/\s+([,.!?।])/g, "$1").replace(/,([.!?।])/g, "$1").replace(/\s{2,}/g, " ").replace(/^[\s,]+|[\s,]+$/g, "");
  return { title: put(c.title) || "Numerologist AI", body: put(c.body) };
}
export async function selvesOf(userIds) {
  const rows = await collection("people").find({ userId: { $in: userIds }, isSelf: true, hiddenAt: null });
  const out = new Map();
  for (const r of rows) try { out.set(r.userId, unsealPerson(r)); } catch { /* unreadable: treated as having no profile */ }
  return out;
}
const SAMPLE = { fullName: "Meera Raghunathan", dob: "1994-10-16", tradition: "indian" };
/** What the blanks look like filled in, for the console's preview. An invented person. */
export const sample = () => { const d = dayReading(SAMPLE, todayIn("Asia/Kolkata")); return { name: "Meera", today: d.line, month: d.monthLine, year: d.yearLine }; };

async function translated(n) {
  if (!n.translate) return {};
  try {
    const { texts, usage, model } = await translateNotice(n, (await getSettings()).backupModel);
    if (usage) await countTokens(model, usage);
    return texts;
  } catch (e) { console.warn("notice translation", e.message.slice(0, 140)); return {}; }
}

// --- making and changing ---

export async function saveNotice(input, { by, origin, old = null, now = Date.now() }) {
  if (input.when.repeat === "once" && instant(input.when.date, input.when.time, input.when.zone) <= now) throw new Stop(422, "invalid", "That time has passed. Choose a later one, or send it now.");
  if (input.picture && !(await collection("pictures").findOne({ id: input.picture }))) throw new Stop(422, "invalid", "That picture is gone. Add it again.");
  const first = firstTime(input.when, now);
  if (!first && input.when.repeat !== "now") throw new Stop(422, "invalid", "With those dates it would never be sent.");
  const same = old && old.title === input.title && old.body === input.body && old.translate === input.translate && Object.keys(old.texts ?? {}).length;
  const notice = { ...input, texts: same ? old.texts : await translated(input), origin, status: "on", nextDate: first, nextAt: first ? opensAt(input.when, first) : null, since: now, updatedAt: now };
  // A day that is open but hasn't reached anyone starts again with the new words.
  if (old) await collection("noticeRuns").deleteMany({ noticeId: old.id, status: "open", startedAt: null });
  if (old) { await collection("notices").updateOne({ id: old.id }, { $set: notice }); return { ...old, ...notice }; }
  Object.assign(notice, { id: newId(), createdAt: now, createdBy: by, hiddenAt: null });
  await collection("notices").insertOne(notice);
  if (input.when.repeat === "now") await openRun(notice, todayIn("UTC", new Date(now)), now);
  return notice;
}

/** Turns one due date into a run, split by time zone when it follows each person's own clock. */
export async function openRun(notice, on, now) {
  const { when, audience } = notice;
  let parts = [{ zones: null, at: when.repeat === "now" ? now : instant(on, when.time, when.zone) }];
  if (when.clock === "theirs") {
    const byTime = new Map(), zones = await collection("users").distinct("tz", { deletedAt: null, mergedInto: null });
    for (const z of new Set([null, ...zones])) { const at = instant(on, when.time, (z && validZone(z)) || when.zone); byTime.set(at, [...(byTime.get(at) ?? []), z]); }
    parts = [...byTime].sort(([a], [b]) => a - b).map(([at, z]) => ({ zones: z, at }));
  }
  const { title, body, picture, open } = notice, texts = notice.translate && !Object.keys(notice.texts ?? {}).length ? await translated(notice) : notice.texts ?? {};
  const run = { id: uuidOf(`${notice.id}:${on}:${when.repeat === "now" ? now : ""}`), noticeId: notice.id, on, repeats: !["now", "once"].includes(when.repeat), title, body, texts, picture, open, origin: notice.origin, audience, asOf: now, status: "open", parts: parts.map((p) => ({ ...p, cursor: "", done: false })), nextAt: parts[0].at, leaseUntil: 0, worker: "", people: 0, phones: 0, failed: 0, seen: 0, missed: 0, problem: "", createdAt: now, startedAt: null, finishedAt: null };
  // Two servers may get here together. The ID is the same for both, so only one is kept.
  await collection("noticeRuns").insertNew([run]);
  return run;
}
/** An ID that is always the same for the same input, so nothing is sent twice. */
export const uuidOf = (s) => crypto.createHash("sha256").update(s).digest("hex").replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*$/, "$1-$2-8$3-a$4-$5"); // a valid version 8 UUID

export async function changeNotice(n, action, now = Date.now()) {
  const set = (patch) => collection("notices").updateOne({ id: n.id }, { $set: { updatedAt: now, ...patch } });
  if (action === "pause") return set({ status: "paused" });
  if (action === "resume") {
    const first = firstTime(n.when, now);
    // Anything missed while it was paused stays missed.
    return set({ status: "on", since: now, ...(n.when.repeat === "once" ? {} : { nextDate: first, nextAt: first ? opensAt(n.when, first) : null }) });
  }
  if (action === "stop" || action === "delete") {
    await set({ status: "stopped", nextDate: null, nextAt: null, ...(action === "delete" ? { hiddenAt: now } : {}) });
    return collection("noticeRuns").updateMany({ noticeId: n.id, status: "open" }, { $set: { status: "stopped", finishedAt: now } });
  }
  throw new Stop(404, "missing", "Unknown action.");
}

// --- pictures ---

/** Checks a picture (see jpeg.js), draws it again smaller, and gives it a random name. Every phone downloads it, so small matters. */
export async function savePicture(base64) {
  const ok = openJpeg(base64, { maxBytes: 2_900_000, minSide: 40, maxSide: 2000 });
  if (ok.problem) throw new Stop(422, "file", ok.hostile ? `That file was refused: ${ok.problem}.` : ok.problem === "too large" ? "That picture is too large." : "That picture is the wrong size, or can't be read.", { hostile: ok.hostile, reason: ok.problem });
  let out;
  try {
    out = await sharp(Buffer.from(ok.base64, "base64"), { limitInputPixels: 4_200_000, failOn: "error" }).rotate().resize({ width: 1000, height: 1000, fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 76, mozjpeg: true }).toBuffer({ resolveWithObject: true });
  } catch { throw new Stop(422, "file", "That file can't be read as a picture."); }
  const doc = { id: newId(), at: Date.now(), data: out.data.toString("base64"), width: out.info.width, height: out.info.height, bytes: out.data.length };
  await collection("pictures").insertOne(doc);
  return { id: doc.id, width: doc.width, height: doc.height, bytes: doc.bytes };
}
const recent = new Map(); // so a crowd opening the same one doesn't reach the database
export async function pictureData(id) {
  if (!recent.has(id)) {
    const doc = await collection("pictures").findOne({ id });
    if (!doc) return null;
    if (recent.size >= 12) recent.delete(recent.keys().next().value);
    recent.set(id, Buffer.from(doc.data, "base64"));
  }
  return recent.get(id);
}

// --- the app's side ---

const INBOX_DAYS = 45;
export const unread = (userId) => collection("inbox").count({ userId, seenAt: null });
export async function inbox(user) {
  const rows = await collection("inbox").find({ userId: user.id }, { sort: { at: -1 }, limit: 30 });
  if (!rows.length) return [];
  const runs = new Map((await collection("noticeRuns").find({ id: { $in: [...new Set(rows.map((r) => r.runId))] } })).map((r) => [r.id, r]));
  const person = rows.some((r) => runs.has(r.runId) && hasBlanks(runs.get(r.runId))) ? (await selvesOf([user.id])).get(user.id) : null;
  return rows.filter((r) => runs.has(r.runId)).map((r) => { const run = runs.get(r.runId); return { id: r.id, ...wordsFor(run, { lang: user.lang, person, on: r.on }), picture: run.picture, open: run.open, at: r.at, seen: Boolean(r.seenAt) }; });
}
/** Marks as seen, and counts each one once for the console. */
export async function markSeen(userId, ids) {
  const rows = await collection("inbox").find({ userId, seenAt: null, ...(ids ? { id: { $in: ids } } : {}) }, { limit: 100 });
  for (const r of rows) await collection("noticeRuns").updateOne({ id: r.runId }, { $inc: { seen: 1 } });
  if (rows.length) await collection("inbox").updateMany({ userId, id: { $in: rows.map((r) => r.id) } }, { $set: { seenAt: Date.now() } });
}

export async function tidyNotices(now = Date.now()) {
  await collection("inbox").deleteMany({ at: { $lt: now - INBOX_DAYS * DAY } });
  await collection("noticeRuns").deleteMany({ status: { $ne: "open" }, createdAt: { $lt: now - 180 * DAY } });
  const [plans, runs, old] = await Promise.all([collection("notices").distinct("picture", { hiddenAt: null }), collection("noticeRuns").distinct("picture"), collection("pictures").distinct("id", { at: { $lt: now - 48 * HOUR } })]);
  const used = new Set([...plans, ...runs]), loose = old.filter((p) => !used.has(p));
  if (loose.length) await collection("pictures").deleteMany({ id: { $in: loose } });
}
