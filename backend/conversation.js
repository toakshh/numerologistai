// One message in, one reply out. Everything that has to happen in between, in order.

import { FORECAST_VERSION, buildChart, greeting, todayIn } from "./engine/index.js";
import { contextParts, natal } from "./brain/context.js";
import { CARE, DEFLECT, LeakError, REFUSAL, careLanguage, clean, helpFor, isCode, isCrisis, isInjection, outputGate, safeNote, tooHeavy } from "./brain/guard.js";
import { extractNotes, moderate, streamReply } from "./brain/model.js";
import { CHAT, READING } from "./brain/persona.js";
import { did } from "./activity.js";
import { translator } from "./i18n.js";
import { LANGUAGES, langOf } from "./languages.js";
import { collection } from "./db.js";
import { seal, sha256 } from "./crypto.js";
import { fingerprint, keep, personInputs, recall } from "./fingerprint.js";
import { slots, strike } from "./shield.js";
import { countTokens, getSettings, metric, overBudget, refund, remaining, safetyEvent, spend } from "./settings.js";
import { addText, getPerson, listPeople, savePerson, termsOk, unsealAll, userKey } from "./users.js";

/** How much recent talk the model sees: 24 to 35 messages. The start moves in steps of 12, so what came before is recognised by the provider and costs a tenth. */
const HISTORY = 24, STEP = 12;
const MAX_NOTES = 40;
const RETURN_AFTER = 6 * 36e5;
const writing = slots(60);
const full = () => { throw new Stop(503, "busy", "Many people are talking with Anka right now. Try again in a moment."); };

export class Stop extends Error {
  constructor(status, code, message, extra = {}) { super(message); Object.assign(this, { status, code, extra }); }
}

const busy = new Set();
/** One reply at a time per person using the app. */
async function exclusive(user, fn) {
  if (busy.has(user.id)) throw new Stop(409, "busy", "Anka is still answering your last message.");
  busy.add(user.id);
  try { return await fn(); } finally { busy.delete(user.id); }
}

/** Everything that must be true before the AI is used. Someone in danger is answered before this runs. */
export async function ready(user) {
  if (!termsOk(user)) throw new Stop(403, "terms", "Please accept the terms to continue.");
  const s = await getSettings();
  if (!s.chatEnabled) throw new Stop(503, "paused", s.notice || "Anka is resting for a little while. Please come back soon.");
  if (await overBudget()) throw new Stop(503, "paused", "Anka has spoken with a lot of people today. Please come back tomorrow.");
  return s;
}

async function setup(user, personId, tz) {
  const person = await getPerson(user.id, personId);
  if (!person) throw new Stop(404, "person", "That profile no longer exists.");
  const today = todayIn(tz);
  const chart = buildChart(person, today);
  const [people, notes] = await Promise.all([
    person.isSelf ? [] : listPeople(user.id),
    person.memoryOn ? collection("memories").find({ userId: user.id, personId }, { sort: { at: 1 } }).then(unsealAll) : [],
  ]);
  const lang = langOf(user.lang);
  return { lang, language: LANGUAGES[lang].ai, t: translator(lang), person, chart, today, notes, selfPerson: people.find((p) => p.isSelf) };
}

const LIMITS = {
  messages: ["That's all the messages for today as a guest. Create a free account to keep going, or come back tomorrow.", "That's all the messages for today. They come back tomorrow."],
  readings: ["That's all the readings for today as a guest. Create a free account to keep going, or come back tomorrow.", "That's all the readings for today. They come back tomorrow."],
};
const spendError = async (user, what) => new Stop(429, "limit", LIMITS[what][user.guest ? 0 : 1], { guest: user.guest, ...(await remaining(user)) });

/** emit(event, data) sends to the client. Resolves when the reply is stored. */
export const chat = (user, { personId, text: raw, clientId, tz, opening }, emit) => exclusive(user, async () => {
  const text = clean(raw);
  if (!text) throw new Stop(422, "empty", "Write something first.");
  if (tooHeavy(text)) throw new Stop(422, "invalid", "That's a lot for one message. Try it in two parts.");
  const key = userKey(user.id);

  const seen = await collection("messages").findOne({ userId: user.id, clientId, role: "user" });
  if (seen) {
    const reply = await collection("messages").findOne({ userId: user.id, clientId, role: "assistant" });
    if (reply) { const [r] = unsealAll([reply]); emit("done", { id: r.id, text: r.text, help: r.help, ...(await remaining(user)) }); return; }
  }

  const mine = { userId: user.id, personId, hiddenAt: null };
  const [s, latest, total] = await Promise.all([setup(user, personId, tz), collection("messages").find(mine, { sort: { at: -1 }, limit: HISTORY + STEP }), collection("messages").count(mine)]);
  const keepLast = total <= HISTORY ? total : HISTORY + ((total - HISTORY) % STEP);
  const prior = unsealAll(latest.slice(0, keepLast)).reverse().filter((m) => m.clientId !== clientId);
  const store = (role, value, extra = {}) => addText("messages", { userId: user.id, personId, clientId, role, ...extra }, value);
  const answer = async (value, help) => {
    const m = await store("assistant", help ? { text: value, help } : value);
    emit("done", { id: m.id, text: value, help, ...(await remaining(user)) });
  };

  // Danger first: before limits, budgets, maintenance or any outside service.
  let verdict = isCrisis(text) ? "crisis" : null, checking = null;
  if (!verdict) {
    const settings = await ready(user);
    s.settings = settings;
    // Checked while the reply is being written. Nothing is shown until it passes.
    checking = moderate(text, settings.notesModel);
  }
  const care = async () => {
    if (!seen && !(await collection("messages").findOne({ userId: user.id, clientId, role: "user" }))) await store("user", text);
    await safetyEvent("crisis", key);
    did(user, "help");
    return answer(translator(careLanguage(text, s.lang))(CARE), helpFor(tz));
  };
  if (verdict === "crisis") return care();

  if (!seen) {
    const allowed = await spend(user, "chat");
    if (!allowed.ok) { if ((await checking) === "crisis") return care(); throw await spendError(user, "messages"); }
    if (!prior.length) prior.push(await store("assistant", greeting(s.person, s.chart, s.t), { clientId: null, at: Date.now() - 1 }));
    else if (opening && s.person.followUp) prior.push(await store("assistant", s.person.followUp, { clientId: null, at: Date.now() - 1 }));
    await store("user", text);
  }
  emit("start", {});
  /** Answers for a message the check has stopped, and says whether it did. */
  const stopped = async () => {
    const v = await checking;
    if (v === "crisis") { if (!seen) await refund(user, "chat"); await care(); return true; }
    if (v === "refuse") { await safetyEvent("refused", key); await answer(s.t(REFUSAL)); return true; }
    return false;
  };
  if (isInjection(text) || isCode(raw)) {
    if (await stopped()) return;
    await safetyEvent("injection", key); strike(user.ip, "injection", { path: "/api/chat", who: key }); return answer(s.t(DEFLECT));
  }

  const numbers = s.person.isSelf ? natal(s.chart) : null;
  // An opening question depends on nothing but the profile, so it may have been answered before.
  const opener = prior.every((m) => m.role === "assistant") && !s.notes.length && !s.person.summary;
  const fp = s.settings.reuseResults && opener ? fingerprint({ kind: "chat", lang: s.lang, v: VERSION.chat, model: s.settings.chatModel, effort: s.settings.effort, day: s.today, text, person: personInputs(s.person, s.chart, s.selfPerson) }) : null;
  const saved = fp && (await recall(fp));
  if (saved) {
    if (await stopped()) return;
    replay(saved, emit);
    if (!seen) await refund(user, "chat");
    const m = await store("assistant", saved, { fp });
    emit("done", { id: m.id, text: saved, ...(await remaining(user)) });
    await metric({ chats: 1 });
    did(user, "message", { detail: "saved result" });
    if (s.person.memoryOn) remember(user, s, { user: text, anka: saved }, key).catch((e) => console.error("memory", e.message));
    return;
  }

  const { fixed, moving } = contextParts({ ...s, memories: s.notes, summary: s.person.memoryOn ? s.person.summary : "", lastAt: prior.findLast((m) => m.role === "user")?.at });
  const input = [
    { role: "developer", content: fixed },
    ...prior.map((m) => ({ role: m.role, content: m.text })),
    { role: "developer", content: moving },
    { role: "user", content: text },
  ];
  const { text: reply, tokens, model, clean: good, halted } = await writing.run(() => speak({ user, emit, numbers, instructions: CHAT, input, ctx: s, settings: s.settings, model: s.settings.chatModel, maxTokens: 2500, checking, onFail: () => (seen ? null : refund(user, "chat")) }), async () => { if (!seen) await refund(user, "chat"); full(); });
  if (halted) { await stopped(); return; }
  if (fp && good) await keep(fp, "chat", user.id, reply, tokens);
  const m = await store("assistant", reply, { model, ...(fp && good ? { fp } : {}) });
  emit("done", { id: m.id, text: reply, ...(await remaining(user)) });
  await metric({ chats: 1 });
  did(user, "message");
  if (s.person.memoryOn) remember(user, s, { user: text, anka: reply }, key).catch((e) => console.error("memory", e.message));
});

async function speak({ user, emit, numbers, instructions, input, ctx, settings, model, maxTokens, onFail, kind, checking = null }) {
  const key = userKey(user.id);
  const gate = outputGate({ numbers, onFix: (n) => metric({ numbersCorrected: n }) });
  let tokens = 0, used = model, cleared = !checking, waiting = "";
  checking?.then((v) => { if (v === "ok") cleared = true; });
  const send = (t) => { if (!cleared) { waiting += t; return; } const all = waiting + t; waiting = ""; if (all) emit("delta", { text: all }); };
  /** Once the first words exist, there is no point writing on if the message is about to be stopped. */
  const halted = async () => !cleared && (await checking) !== "ok";
  try {
    const stream = streamReply({ model, backup: settings.backupModel, instructions, input, ctx: { person: ctx.person, chart: ctx.chart, today: ctx.today }, effort: settings.effort, verbosity: kind === "reading" ? "medium" : settings.verbosity, maxTokens, userKey: key, kind });
    for await (const part of stream) {
      if (part.delta) { if (await halted()) return { halted: true }; send(gate.push(part.delta)); }
      if (part.usage) { used = part.model; tokens = part.usage.input + part.usage.output; countTokens(part.model, part.usage); }
    }
    if (await halted()) return { halted: true };
    send(gate.end());
    if (!gate.text) throw new Error("empty reply");
  } catch (err) {
    if (err instanceof LeakError) { await safetyEvent("leak", key); strike(user.ip, "injection", { who: key }); return { text: ctx.t(DEFLECT), tokens, clean: false }; }
    await onFail?.();
    await metric({ errors: 1 });
    console.error("model", err?.status ?? "", err?.message);
    throw new Stop(502, "model", "I lost my thread there. Try sending that again.");
  }
  if ((await moderate(gate.text, settings.notesModel)) === "refuse") { await safetyEvent("output", key); return { text: ctx.t(REFUSAL), tokens, clean: false }; }
  return { text: gate.text, tokens, model: used, clean: true };
}

/** Updates what Anka remembers. Runs after the reply, so it never slows it down. */
async function remember(user, { person, notes, today, lang }, exchange, key) {
  const { notes: change, usage, model } = await extractNotes({ today, language: LANGUAGES[lang].ai, notes: notes.map((n) => ({ id: n.id, text: n.text })), summary: person.summary ?? "", exchange }, (await getSettings()).notesModel, key);
  await countTokens(model, usage);
  const known = new Set(notes.map((n) => n.id));
  const at = Date.now();
  for (const noteId of change.remove) if (known.has(noteId)) await collection("memories").deleteMany({ id: noteId, userId: user.id });
  for (const u of change.update) {
    const t = safeNote(u.text);
    if (t && known.has(u.id)) await collection("memories").updateOne({ id: u.id, userId: user.id }, { $set: { sealed: seal(t, u.id), at } });
  }
  const have = new Set(notes.map((n) => n.text.toLowerCase()));
  for (const raw of change.add.slice(0, 6)) {
    const t = safeNote(raw);
    if (t && !have.has(t.toLowerCase())) await addText("memories", { userId: user.id, personId: person.id }, t);
  }
  const extra = await collection("memories").find({ userId: user.id, personId: person.id }, { sort: { at: -1 }, skip: MAX_NOTES });
  if (extra.length) await collection("memories").deleteMany({ id: { $in: extra.map((e) => e.id) } });
  // Re-read: the person may have edited their profile while this ran.
  const fresh = await getPerson(user.id, person.id);
  if (!fresh?.memoryOn) return;
  await savePerson(user.id, { ...fresh, summary: clean(change.summary, 700), followUp: safeNote(change.followUp) ?? "", asks: change.asks.map((a) => clean(a, 60)).filter(Boolean).slice(0, 3), asksLang: lang }, fresh);
}

/** Conversation so far, plus how Anka opens if they've been away. */
export async function thread(user, personId, before) {
  const person = await getPerson(user.id, personId);
  if (!person) throw new Stop(404, "person", "That profile no longer exists.");
  const fits = person.memoryOn && (person.asksLang ?? "en") === langOf(user.lang);
  const q = { userId: user.id, personId, hiddenAt: null, ...(before ? { at: { $lt: before } } : {}) };
  const rows = unsealAll(await collection("messages").find(q, { sort: { at: -1 }, limit: 40 })).reverse();
  const last = rows.at(-1);
  return {
    messages: rows.map((m) => ({ id: m.id, role: m.role, text: m.text, at: m.at, help: m.help, feedback: m.feedback })),
    more: rows.length === 40,
    opening: !before && fits && last && Date.now() - last.at > RETURN_AFTER ? person.followUp || null : null,
    asks: fits ? person.asks ?? [] : [],
  };
}

/** A saved result, sent in the same shape as a fresh one. */
function replay(text, emit) { for (const bit of text.match(/[\s\S]{1,240}(?=\s|$)|[\s\S]+$/g) ?? []) emit("delta", { text: bit }); }

/** Changes whenever the instructions do, so old results are never served for new wording. */
const VERSION = { chat: sha256(CHAT + FORECAST_VERSION).slice(0, 12), reading: sha256(READING + FORECAST_VERSION).slice(0, 12) };

export const reading = (user, { personId, topic, tz, fresh }, emit) => exclusive(user, async () => {
  const settings = await ready(user);
  const s = await setup(user, personId, tz);
  if (s.chart.age < 18 && ["love", "money", "complete"].includes(topic.id)) throw new Stop(403, "age", "This reading is for adults. Try studies or rhythm and habits instead.");
  if (topic.access === "soon") throw new Stop(403, "soon", "This reading isn't open yet.");
  if (topic.access === "members" && user.guest) throw new Stop(403, "members", "This reading is for people with an account. It's free to create one.");
  const summary = s.person.memoryOn ? s.person.summary ?? "" : "";
  const fp = settings.reuseResults ? fingerprint({ kind: "reading", lang: s.lang, v: VERSION.reading, topic: topic.id, guidance: sha256(topic.guidance), title: topic.title, model: settings.readingModel, effort: settings.effort, month: s.today.slice(0, 7), person: personInputs(s.person, s.chart, s.selfPerson), notes: s.notes.map((n) => n.text).sort(), summary }) : null;
  const finish = async (value, extra = {}) => {
    const saved = await addText("readings", { userId: user.id, personId, topicId: topic.id, title: topic.title, ...extra }, value);
    await metric({ readings: 1 });
    emit("done", { id: saved.id, text: value, at: saved.at, ...(await remaining(user)) });
  };
  const known = fp && !fresh && (await recall(fp));
  if (known) {
    emit("start", {});
    replay(known, emit);
    did(user, "reading", { detail: `${topic.title}, saved result` });
    return finish(known, { fp });
  }
  const allowed = await spend(user, "reading");
  if (!allowed.ok) throw await spendError(user, "readings");
  emit("start", {});
  const about = contextParts({ ...s, memories: s.notes, summary });
  const input = [
    { role: "developer", content: about.fixed },
    { role: "developer", content: about.moving },
    { role: "developer", content: `SUBJECT: ${topic.title}\n${topic.guidance}` },
    { role: "user", content: "Write my reading." },
  ];
  const { text: value, tokens, model, clean: good } = await writing.run(() => speak({ user, emit, numbers: s.person.isSelf ? natal(s.chart) : null, instructions: READING, input, ctx: s, settings, model: settings.readingModel, maxTokens: 6000, onFail: () => refund(user, "reading"), kind: "reading" }), async () => { await refund(user, "reading"); full(); });
  if (fp && good) await keep(fp, "reading", user.id, value, tokens);
  did(user, "reading", { detail: topic.title });
  await finish(value, { model, ...(fp && good ? { fp } : {}) });
});
