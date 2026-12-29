// Sends notifications a small batch at a time, with a rest between batches, so a
// message to a hundred thousand people never competes with someone's chat.
//
// Every step is written down before the next begins. If the server restarts it
// carries on from the last batch, and nobody is sent the same thing twice. Two
// servers can run this at once: each run is held by one of them at a time.

import { collection } from "./db.js";
import { id as newId } from "./crypto.js";
import { addDays, todayIn } from "./engine/core.js";
import { hasBlanks, nextDate, openRun, opensAt, selvesOf, uuidOf, validZone, whoIs, wordsFor } from "./notices.js";
import { canPush, dropPhone, phonesOf, push, PushRefused } from "./push.js";
import { getSettings } from "./settings.js";

export const BATCH = 200;
const AT_ONCE = 20; // messages to Google in flight together
const HOLD = 90_000; // how long a run stays ours without a sign of life
const LATE = { repeats: 4 * 36e5, once: 24 * 36e5 }; // a morning note is no use at night
const ME = newId();
const nap = (ms) => new Promise((r) => setTimeout(r, ms));

/** Turns every plan that has fallen due into a run. */
async function openDue(now) {
  for (const n of await collection("notices").find({ status: "on", nextAt: { $gt: 0, $lte: now } }, { sort: { nextAt: 1 }, limit: 50 })) {
    await openRun(n, n.nextDate, now);
    const d = n.when.repeat === "once" ? null : nextDate(n.when, addDays(n.nextDate, 1));
    await collection("notices").updateOne({ id: n.id, nextDate: n.nextDate }, { $set: { nextDate: d, nextAt: d ? opensAt(n.when, d) : null } });
  }
}

async function finish(run, patch, now) {
  await collection("noticeRuns").updateOne({ id: run.id }, { $set: { ...patch, finishedAt: now, leaseUntil: 0 } });
  const n = await collection("notices").findOne({ id: run.noticeId });
  if (n?.status === "on" && !n.nextAt && !(await collection("noticeRuns").count({ noticeId: n.id, status: "open" }))) await collection("notices").updateOne({ id: n.id }, { $set: { status: "done" } });
}

/** Handles one batch of one run. Returns how many people it reached, or null to leave the run alone for now. */
async function step(run, now) {
  const ours = await collection("noticeRuns").updateOne({ id: run.id, status: "open", leaseUntil: { $lt: now } }, { $set: { leaseUntil: now + HOLD, worker: ME } });
  if (!ours.matched && !(await collection("noticeRuns").updateOne({ id: run.id, status: "open", worker: ME }, { $set: { leaseUntil: now + HOLD } })).matched) return null; // another server has it
  const save = (set, inc) => collection("noticeRuns").updateOne({ id: run.id, worker: ME }, { $set: set, ...(inc ? { $inc: inc } : {}) });
  const notice = await collection("notices").findOne({ id: run.noticeId });
  if (!notice || notice.status === "stopped") { await finish(run, { status: "stopped" }, now); return 0; }
  if (notice.status === "paused") { await save({ nextAt: now + 60_000 }); return 0; }

  const parts = run.parts, i = parts.findIndex((p) => !p.done && p.at <= now), part = parts[i];
  const close = async (inc, set = {}) => {
    const left = parts.filter((p, k) => k !== i && !p.done);
    if (left.length) await save({ [`parts.${i}.done`]: true, nextAt: Math.min(...left.map((p) => p.at)), ...set }, inc);
    else { await save({ [`parts.${i}.done`]: true, ...set }, inc); await finish(run, { status: "done" }, Date.now()); }
  };
  if (!part) { await save({ nextAt: Math.min(...parts.filter((p) => !p.done).map((p) => p.at)) }); return 0; }

  const all = whoIs(run.audience, run.asOf), who = { ...all, ...(part.zones ? { tz: { $in: part.zones } } : {}) };
  if (!part.cursor) {
    if (run.repeats && part.at < notice.since - 60_000) { await close(); return 0; } // this zone's hour had passed before the plan was made
    if (now - part.at > (run.repeats ? LATE.repeats : LATE.once)) { await close({ missed: await collection("users").count(who) }); return 0; }
  }
  const users = await collection("users").find({ ...who, id: { ...all.id, $gt: part.cursor } }, { sort: { id: 1 }, limit: BATCH });
  if (!users.length) { await close(); return 0; }

  const dateOf = (u) => todayIn((u.tz && validZone(u.tz)) || notice.when.zone || "UTC", new Date(now));
  const entries = users.map((u) => ({ id: uuidOf(`${run.id}:${u.id}`), userId: u.id, runId: run.id, on: dateOf(u), at: now, seenAt: null }));
  // Only people who didn't have it yet go on to the push, so a restart never rings a phone twice.
  const fresh = new Set((await collection("inbox").insertNew(entries)).map((e) => e.userId));
  const tally = { people: fresh.size, phones: 0, failed: 0 };
  let problem = run.problem;
  if (canPush() && !problem) {
    const reachable = users.filter((u) => u.push && fresh.has(u.id)), ids = reachable.map((u) => u.id);
    const [phones, selves] = ids.length ? await Promise.all([phonesOf(ids), hasBlanks(run) ? selvesOf(ids) : new Map()]) : [new Map(), new Map()];
    const image = run.picture && /^https:/.test(run.origin ?? "") ? `${run.origin}/media/${run.picture}.jpg` : undefined;
    const byUser = new Map(entries.map((e) => [e.userId, e]));
    const jobs = reachable.flatMap((u) => (phones.get(u.id) ?? []).map((p) => ({ u, p })));
    const work = async () => {
      for (let job; !problem && (job = jobs.shift()); ) {
        const { u, p } = job, entry = byUser.get(u.id);
        try {
          const said = wordsFor(run, { lang: u.lang, person: selves.get(u.id), on: entry.on });
          const how = await push(p.token, { ...said, image, tag: run.noticeId, data: { inbox: entry.id, open: run.open } });
          if (how === "sent") tally.phones++; else if (how === "gone") await dropPhone(u.id, p.token); else tally.failed++;
        } catch (e) {
          if (e instanceof PushRefused) problem = e.message; else { tally.failed++; console.error("push", e.message); }
        }
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, work));
  }
  part.cursor = users.at(-1).id;
  const mark = { [`parts.${i}.cursor`]: part.cursor, leaseUntil: Date.now() + HOLD, problem, ...(run.startedAt ? {} : { startedAt: now }) };
  if (users.length < BATCH) await close(tally, mark); else await save(mark, tally);
  return users.length;
}

let busy = false;
/** Opens what is due and sends until there is nothing left. Safe to call at any time. */
export async function sendDue({ now = () => Date.now(), rest = nap } = {}) {
  if (busy) return;
  busy = true;
  try {
    await openDue(now());
    const stuck = new Set(); // one that fails is left for the next round, so it can't hold up the rest
    for (;;) {
      const due = (await collection("noticeRuns").find({ status: "open", nextAt: { $lte: now() } }, { sort: { nextAt: 1 }, limit: 20 + stuck.size })).filter((r) => !stuck.has(r.id));
      if (!due.length) break;
      // One batch each in turn, so a long run doesn't hold up a short one.
      for (const run of due) {
        const began = Date.now(), n = await step(run, now()).catch((e) => { console.error("notification run", run.id, e.message); return null; });
        if (n === null) stuck.add(run.id);
        if (n) await rest(Math.max(50, (n / (await getSettings()).noticeRate) * 60_000 - (Date.now() - began)));
      }
    }
  } finally { busy = false; }
}
const run = () => sendDue().catch((e) => console.error("notifications", e.message));
/** Wakes the sender without making anyone wait for it. */
export const wake = () => { setImmediate(run); };
export function startSender() { setInterval(run, 20_000).unref(); wake(); }
