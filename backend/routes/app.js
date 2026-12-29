// Everything the mobile app calls.

import express from "express";
import { z } from "zod";
import { LIMITS, TRADITIONS, ageOn, hasLatinLetters, parseDate, todayIn } from "../engine/index.js";
import { clean, isInjection, safeNote } from "../brain/guard.js";
import { chat, reading, Stop, thread } from "../conversation.js";
import { forgetPhotos, readPalms } from "../palms.js";
import { did } from "../activity.js";
import { LANGUAGES, langOf } from "../languages.js";
import { collection } from "../db.js";
import { deviceOf, label, link } from "../devices.js";
import { discard } from "../fingerprint.js";
import { bearer, ipOf, isBlocked, limit, limitAll, strike } from "../shield.js";
import { hashPassword, seal } from "../crypto.js";
import { config } from "../config.js";
import { verifyGoogle } from "../google.js";
import { canMail, sendMail } from "../mail.js";
import { inbox, markSeen, unread } from "../notices.js";
import { addPhone, canPush, dropPhone } from "../push.js";
import { getSettings, metric, remaining } from "../settings.js";
import { allTopics, publicTopics } from "../topics.js";
import * as users from "../users.js";
import { email, parse, password, requireUser, stream, tz } from "./http.js";

const router = express.Router();
// Layers, from the outside in: every address, then sign-in attempts, new
// profiles, each account, and finally anything that costs money.
const MINUTE = 60_000, HOUR = 60 * MINUTE;
router.use("/api", limit(MINUTE, 300));
/** Every ID we make is a UUID. Anything else can't exist, so the database is never asked. */
router.param("id", (_req, _res, next, id) => next(/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id) ? undefined : new Stop(404, "missing", "That no longer exists.")));

const authLimit = [limit(MINUTE, 10, { message: "Too many tries. Wait a minute and try again." }), limit(HOUR, 60, { message: "Too many tries. Take a break and try again later." })];
const guestLimit = [limit(HOUR, 40, { message: "Too many new profiles from this network. Try again later, or sign in." }), limitAll(MINUTE, 120, "A lot of people are joining right now. Try again in a minute.")];
const talkLimit = [limit(MINUTE, 12, { by: "user", message: "You're writing faster than Anka can think. Give it a moment." }), limit(MINUTE, 90)];
const userLimit = limit(MINUTE, 120, { by: "user" });

router.get("/api/status", async (_req, res) => {
  const s = await getSettings();
  const [web, ios] = config.googleClientIds;
  res.json({ open: s.chatEnabled, notice: s.notice, guestsAllowed: s.guestsAllowed && !s.shieldUp, palms: s.palmEnabled && s.chatEnabled, topics: await publicTopics(), signIn: { google: web ? { web, ios: ios ?? null } : null, email: canMail() }, push: canPush() });
});

// --- accounts ---

/** A phone blocked in the console can't start again by reinstalling. */
function checkDevice(req) {
  const d = deviceOf(req);
  if (d && isBlocked(`device:${d}`)) throw new Stop(403, "blocked", "This phone can't open a new account. Write to support if you think that's a mistake.");
  return d;
}

const NEED_TERMS = "Please accept the terms to continue.";
router.post("/api/guest", guestLimit, async (req, res) => {
  const body = parse(z.object({ accepted: z.literal(true, NEED_TERMS), lang: z.string().max(12).optional(), tz }), req.body);
  const device = checkDevice(req);
  const s = await getSettings();
  if (!s.guestsAllowed || s.shieldUp) throw new Stop(403, "guests", "Please create an account to continue.");
  const user = await users.createGuest({ tz: body.tz, lang: langOf(body.lang) });
  await metric({ guests: 1 });
  did(user, "joined", { ip: ipOf(req) });
  await link(user, req);
  res.status(201).json({ token: await users.startSession(user.id), user: users.publicUser(user), left: await remaining({ ...user, device }) });
});

const joining = { accepted: z.boolean().optional(), lang: z.string().max(12).optional(), tz };
/** The guest using this phone, or a fresh account if they came straight to signing up. */
async function guestOrNew(req, body) {
  const current = await users.userByToken(bearer(req));
  if (current?.guest) return current;
  if (!body.accepted) throw new Stop(422, "invalid", NEED_TERMS);
  if ((await getSettings()).shieldUp) throw new Stop(503, "busy", "New accounts are paused for a little while. Please try again later.");
  return users.createGuest({ tz: body.tz, lang: langOf(body.lang) });
}
/** Finishes any kind of sign-in: brings guest data along, links the phone, starts a session. */
async function welcome(req, res, user, { type, created = false }) {
  if (user.suspended) throw new Stop(403, "suspended", "This account has been paused. Write to support if you think that's a mistake.");
  const guest = await users.userByToken(bearer(req));
  if (guest?.guest && guest.id !== user.id) await users.mergeGuest(guest, user);
  if (created) { await users.endAllSessions(user.id); await metric({ members: 1 }); }
  did(user, type, { ip: ipOf(req) });
  await link(user, req);
  res.status(created ? 201 : 200).json({ token: await users.startSession(user.id), user: users.publicUser(user), created });
}

// Google, the main way in.
router.post("/api/auth/google", authLimit, async (req, res) => {
  const body = parse(z.object({ idToken: z.string("Google didn't finish signing you in. Try again.").min(20).max(6000), ...joining }), req.body);
  checkDevice(req);
  const who = await verifyGoogle(body.idToken);
  if (!who) { strike(ipOf(req), "token", { path: req.path }); throw new Stop(401, "google", "Google didn't finish signing you in. Try again."); }
  const known = await users.findByGoogle(who);
  if (known) return welcome(req, res, known, { type: "signed in" });
  if (await users.findByEmail(who.email)) throw new Stop(409, "exists", "This email belongs to an account linked to a different Google sign-in. Report the issue and we'll sort it out.");
  const user = await users.makeMember(await guestOrNew(req, body), { email: who.email, googleId: who.sub });
  await welcome(req, res, user, { type: "registered", created: true });
});

// Email and password, once the address is confirmed with a code.
const mailLimit = [limit(MINUTE, 5, { message: "Too many codes. Wait a minute and try again." }), limit(HOUR, 20, { message: "Too many codes. Try again later." })];
const code = z.string("Enter the 6-digit code.").trim().regex(/^\d{6}$/, "Enter the 6-digit code.");
const mailReady = () => { if (!canMail()) throw new Stop(503, "mail", "Email sign-up isn't available right now. Please use Google."); };
const post = (to, kind, value, lang) => sendMail(to, kind, value, lang).catch((e) => { console.error("mail", e.message); throw new Stop(502, "mail", "We couldn't send the email. Check the address and try again."); });

router.post("/api/auth/email/start", mailLimit, async (req, res) => {
  const body = parse(z.object({ email, password, ...joining }), req.body);
  checkDevice(req); mailReady();
  if (!body.accepted && !(await users.userByToken(bearer(req)))) throw new Stop(422, "invalid", NEED_TERMS);
  const lang = langOf(body.lang);
  // The answer is the same either way, so nobody can test which emails have accounts.
  const taken = await users.findByEmail(body.email);
  const passwordHash = await hashPassword(body.password);
  const value = await users.startCode("verify", body.email, taken ? { taken: true } : { passwordHash });
  if (!value) throw new Stop(429, "slow", "Too many codes for this email. Try again in an hour.");
  await post(body.email, taken ? "exists" : "verify", taken ? null : value, lang);
  res.json({ ok: true });
});
router.post("/api/auth/email/confirm", authLimit, async (req, res) => {
  const body = parse(z.object({ email, code, ...joining }), req.body);
  checkDevice(req);
  const kept = await users.useCode("verify", body.email, body.code);
  if (!kept?.passwordHash || (await users.findByEmail(body.email))) { strike(ipOf(req), "login", { path: req.path }); throw new Stop(401, "code", "That code isn't right, or it has expired. Ask for a new one."); }
  const user = await users.makeMember(await guestOrNew(req, body), { email: body.email, passwordHash: kept.passwordHash });
  await welcome(req, res, user, { type: "registered", created: true });
});
router.post("/api/auth/reset/start", mailLimit, async (req, res) => {
  const body = parse(z.object({ email, lang: z.string().max(12).optional() }), req.body);
  mailReady();
  const user = await users.findByEmail(body.email);
  const value = await users.startCode("reset", body.email);
  if (!value) throw new Stop(429, "slow", "Too many codes for this email. Try again in an hour.");
  if (user) await post(body.email, "reset", value, langOf(body.lang));
  res.json({ ok: true });
});
router.post("/api/auth/reset/confirm", authLimit, async (req, res) => {
  const body = parse(z.object({ email, code, password }), req.body);
  const good = await users.useCode("reset", body.email, body.code);
  const user = good && (await users.findByEmail(body.email));
  if (!user) { strike(ipOf(req), "recover", { path: req.path }); throw new Stop(401, "code", "That code isn't right, or it has expired. Ask for a new one."); }
  await users.setPassword(user, body.password);
  lockout.clear(body.email);
  await welcome(req, res, { ...user, passwordHash: "set" }, { type: "reset password" });
});

router.post("/api/auth/login", authLimit, async (req, res) => {
  const body = parse(z.object({ email, password: z.string("Enter your password.").min(1, "Enter your password.").max(200) }), req.body);
  await lockout.check(body.email);
  const user = await users.checkLogin(body.email, body.password);
  if (!user) { lockout.fail(body.email); strike(ipOf(req), "login", { path: req.path }); throw new Stop(401, "wrong", "That email and password don't match."); }
  lockout.clear(body.email);
  await welcome(req, res, user, { type: "signed in" });
});

// For someone who can't get in. No account needed.
router.post("/api/issues", [limit(MINUTE, 3), limit(HOUR, 8, { message: "Thank you, we have your report." })], async (req, res) => {
  const body = parse(z.object({ message: z.string("Tell us what happened.").trim().min(5, "Tell us what happened.").max(LIMITS.issue), contact: z.string().trim().max(LIMITS.contact).optional(), lang: z.string().max(12).optional() }), req.body);
  await users.addText("feedback", { userId: null, about: null, kind: "sign-in", value: -1, reasons: ["sign-in"], model: null, lang: langOf(body.lang), status: "new" }, { note: clean(body.message, LIMITS.issue), contact: clean(body.contact, LIMITS.contact), device: label(req) });
  await metric({ issues: 1 });
  did(null, "reported a sign-in problem", { ip: ipOf(req) });
  res.status(201).json({ ok: true });
});

/** Slows password guessing against one account, whatever address it comes from. */
const attempts = new Map();
const lockout = {
  async check(e) {
    const a = attempts.get(e);
    if (a && a.n >= 8 && Date.now() - a.at < 15 * 60_000) throw new Stop(429, "locked", "Too many tries on this account. Wait 15 minutes, then try again.");
  },
  fail(e) {
    const a = attempts.get(e);
    attempts.set(e, { n: a && Date.now() - a.at < 15 * 60_000 ? a.n + 1 : 1, at: Date.now() });
    if (attempts.size > 5000) attempts.delete(attempts.keys().next().value);
  },
  clear: (e) => attempts.delete(e),
};

router.use(["/api/me", "/api/inbox", "/api/people", "/api/chat", "/api/readings", "/api/messages", "/api/memories", "/api/reports", "/api/feedback", "/api/auth/logout"], requireUser, userLimit);

router.post("/api/auth/logout", async (req, res) => { await users.endSession(req.token); did(req.user, "signed out"); res.json({ ok: true }); });

router.get("/api/me", async (req, res) => {
  link(req.user, req);
  const people = await users.listPeople(req.user.id);
  res.json({ user: users.publicUser(req.user), people: people.map(users.publicPerson), left: await remaining(req.user), unread: await unread(req.user.id) });
});

router.patch("/api/me", async (req, res) => {
  const { lang } = parse(z.object({ lang: z.enum(Object.keys(LANGUAGES)) }), req.body);
  await collection("users").updateOne({ id: req.user.id }, { $set: { lang } });
  res.json({ user: users.publicUser({ ...req.user, lang }) });
});

router.post("/api/me/terms", async (req, res) => {
  parse(z.object({ accepted: z.literal(true, NEED_TERMS) }), req.body);
  const now = { termsVersion: users.TERMS_VERSION, termsAt: Date.now() };
  await collection("users").updateOne({ id: req.user.id }, { $set: now });
  res.json({ user: users.publicUser({ ...req.user, ...now }) });
});

// --- notifications ---

router.get("/api/inbox", async (req, res) => res.json({ items: await inbox(req.user) }));
router.post("/api/inbox/seen", async (req, res) => {
  const { ids } = parse(z.object({ ids: z.array(z.uuid()).max(30).optional() }), req.body);
  await markSeen(req.user.id, ids);
  res.json({ unread: await unread(req.user.id) });
});
/** The address Google gives a phone, so notifications can reach it. Off means it is forgotten. */
const phoneToken = z.string().min(20).max(4096).regex(/^[\w:.-]+$/);
router.post("/api/me/push", limit(HOUR, 60, { by: "user" }), async (req, res) => {
  const body = parse(z.object({ token: phoneToken, platform: z.enum(["android", "ios"]) }), req.body);
  await addPhone(req.user, body.token, body.platform);
  res.json({ ok: true });
});
router.delete("/api/me/push", async (req, res) => {
  const { token } = parse(z.object({ token: phoneToken.optional() }), req.body);
  await dropPhone(req.user.id, token);
  res.json({ ok: true });
});

/** Closes the account. Nothing in the API erases data: see closeUser in users.js. */
router.post("/api/me/close", authLimit, async (req, res) => {
  if (req.user.passwordHash) {
    const { password: p } = parse(z.object({ password: z.string("Enter your password to confirm.").min(1, "Enter your password to confirm.").max(LIMITS.password) }), req.body);
    if (!(await users.checkLogin(req.user.email, p))) throw new Stop(401, "wrong", "That password doesn't match.");
  }
  await users.closeUser(req.user.id);
  await metric({ closures: 1 });
  did(req.user, "closed account", { ip: ipOf(req) });
  res.json({ ok: true });
});

router.get("/api/me/export", limit(HOUR, 5, { by: "user" }), async (req, res) => {
  did(req.user, "exported data", { ip: ipOf(req) });
  const mine = { userId: req.user.id, hiddenAt: null };
  const all = async (name) => users.unsealAll(await collection(name).find(mine, { sort: { at: 1 } })).map(({ userId, ...d }) => d);
  res.json({ exportedAt: new Date().toISOString(), account: users.publicUser(req.user), people: (await users.listPeople(req.user.id)).map(({ userId, ...p }) => p), messages: await all("messages"), memories: await all("memories"), readings: await all("readings"), palmPhotos: await all("palmPhotos") });
});

// --- people ---

const line = (max) => z.string().max(max).transform((s) => clean(s, max).replace(/\s+/g, " ")).refine((s) => !isInjection(s), "Please describe the person in your own words.").optional();
const personSchema = z.object({
  fullName: z.string("Enter a full name.").max(LIMITS.name).transform((s) => clean(s, LIMITS.name).replace(/\s+/g, " ")).refine(hasLatinLetters, "Write the name in English letters, so each letter can be counted.").refine((s) => !isInjection(s), "That doesn't look like a name."),
  callName: line(LIMITS.callName), dob: z.string("Enter a birth date.").max(10, "Check the birth date.").refine((d) => parseDate(d) && parseDate(d).y >= 1900, "Check the birth date."),
  gender: z.enum(["male", "female", "other"]).optional().or(z.literal("").transform(() => undefined)), relation: line(LIMITS.relation), place: line(LIMITS.place), work: line(LIMITS.work), relationship: line(LIMITS.relationship), focus: line(LIMITS.focus), note: line(LIMITS.about),
  tradition: z.enum(TRADITIONS), isSelf: z.boolean(), memoryOn: z.boolean().default(true), tz,
});

function checkAge(p) {
  const today = todayIn(p.tz);
  if (p.dob > today) throw new Stop(422, "invalid", "That birth date is in the future.", { field: "dob" });
  if (p.isSelf && ageOn(p.dob, today) < 18) throw new Stop(403, "age", "Numerologist AI is for adults. You'll need to be 18 to use it.", { field: "dob" });
}

router.post("/api/people", async (req, res) => {
  const { tz: _tz, ...body } = parse(personSchema, req.body);
  checkAge({ ...body, tz: _tz });
  const people = await users.listPeople(req.user.id);
  if (people.length >= 12) throw new Stop(409, "full", "You can keep up to 12 people. Remove someone first.");
  if (body.isSelf && people.some((p) => p.isSelf)) throw new Stop(409, "self", "Your own profile already exists.");
  if (!body.isSelf) did(req.user, "added a person");
  res.status(201).json({ person: users.publicPerson(await users.savePerson(req.user.id, body)) });
});

router.patch("/api/people/:id", async (req, res) => {
  const old = await users.getPerson(req.user.id, req.params.id);
  if (!old) throw new Stop(404, "person", "That profile no longer exists.");
  const { tz: _tz, ...body } = parse(personSchema.partial(), { ...users.publicPerson(old), ...req.body, isSelf: old.isSelf });
  checkAge({ ...body, tz: _tz });
  if (body.memoryOn === false && old.memoryOn) {
    await collection("memories").deleteMany({ userId: req.user.id, personId: old.id });
    Object.assign(old, { summary: "", followUp: "", asks: [] });
  }
  const { summary, followUp, asks, palm } = old;
  res.json({ person: users.publicPerson(await users.savePerson(req.user.id, { ...body, summary, followUp, asks, palm }, old)) });
});

router.delete("/api/people/:id", async (req, res) => {
  const p = await users.getPerson(req.user.id, req.params.id);
  if (!p) throw new Stop(404, "person", "That profile no longer exists.");
  if (p.isSelf) throw new Stop(409, "self", "This is your own profile. Delete your account to remove it.");
  await users.removePerson(req.user.id, p.id);
  did(req.user, "removed a person");
  res.json({ ok: true });
});

// --- palms: optional, only one's own. What is kept is the processed photo and its details, as the consent text says ---

const word = z.string().max(60).regex(/^[\p{L}\p{N} .,:+/()_-]*$/u).optional(), within = (a, b) => z.number().min(a).max(b).optional();
/** What the camera wrote into the photo. Plain words and numbers only. */
const photoDetails = z.object({ takenAt: z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/).optional(), make: word, model: word, software: word, lens: word, lat: within(-90, 90), lon: within(-180, 180), altitude: within(-500, 20_000), iso: within(0, 1e7), exposure: within(0, 3600), aperture: within(0, 100), focal: within(0, 5000), width: within(1, 50_000), height: within(1, 50_000) }).strip().catch({});

const palmLimit = [limit(MINUTE, 3, { by: "user" }), limit(HOUR, 12, { by: "user" }), limit(HOUR, 60), limitAll(MINUTE, 60, "Many people are talking with Anka right now. Try again in a moment.")];
router.post("/api/people/:id/palm", palmLimit, express.json({ limit: "2600kb" }), async (req, res) => {
  const body = parse(z.object({ left: z.string("Add a photo of each palm.").max(1_260_000, "That photo is too large."), right: z.string("Add a photo of each palm.").max(1_260_000, "That photo is too large."), writes: z.enum(["left", "right"]), agreed: z.literal(true, "Please confirm these are your own hands first."), details: z.object({ left: photoDetails, right: photoDetails }).optional() }).strict(), req.body);
  res.json(await readPalms(req.user, { ...body, personId: req.params.id, device: label(req) }));
});
/** So people can see exactly what is kept. */
router.get("/api/people/:id/palm", limit(HOUR, 60, { by: "user" }), async (req, res) => {
  const [doc] = users.unsealAll(await collection("palmPhotos").find({ userId: req.user.id, personId: req.params.id }, { sort: { at: -1 }, limit: 1 }));
  res.json({ photos: doc?.photos ?? null, device: doc?.device ?? null, at: doc?.at ?? null });
});
router.delete("/api/people/:id/palm", async (req, res) => {
  const p = await users.getPerson(req.user.id, req.params.id);
  await forgetPhotos(req.user.id, req.params.id);
  if (p?.palm) { const { palm, ...rest } = p; await users.savePerson(req.user.id, rest, p); did(req.user, "removed their palm reading"); }
  res.json({ ok: true });
});

// --- talking ---

router.get("/api/people/:id/thread", async (req, res) => {
  const before = Number(req.query.before) || undefined;
  res.json({ ...(await thread(req.user, req.params.id, before)), left: await remaining(req.user) });
});

router.delete("/api/people/:id/thread", async (req, res) => {
  await users.hideThread(req.user.id, req.params.id);
  did(req.user, "cleared a chat");
  const p = await users.getPerson(req.user.id, req.params.id);
  if (p) await users.savePerson(req.user.id, { ...p, summary: "", followUp: "", asks: [] }, p);
  res.json({ ok: true });
});

router.post("/api/chat", talkLimit, async (req, res) => {
  const body = parse(z.object({ personId: z.uuid(), text: z.string().min(1, "Write something first.").max(LIMITS.message, "That's a long message. Try it in two parts."), clientId: z.uuid(), opening: z.boolean().optional(), tz }), req.body);
  await stream(res, (emit) => chat(req.user, body, emit));
});

// --- what felt right and what didn't ---

const LIKED = ["true", "timing", "kind", "useful", "other"], WRONG = ["not-me", "vague", "wrong-number", "too-long", "tone", "language", "other"];
router.post("/api/feedback", limit(HOUR, 60, { by: "user" }), async (req, res) => {
  const b = parse(z.object({ messageId: z.uuid().optional(), readingId: z.uuid().optional(), value: z.union([z.literal(1), z.literal(-1), z.literal(0)]), reasons: z.array(z.enum([...LIKED, ...WRONG])).max(6).default([]), note: z.string().max(LIMITS.feedback).optional() }), req.body);
  const mine = { userId: req.user.id };
  const about = b.messageId ?? b.readingId ?? null;
  let context = {}, doc = null;
  if (about) {
    const name = b.messageId ? "messages" : "readings";
    doc = await collection(name).findOne({ ...mine, id: about });
    if (!doc) throw new Stop(404, "missing", "That message no longer exists.");
    const [open] = users.unsealAll([doc]);
    const [asked] = b.messageId ? users.unsealAll(await collection("messages").find({ ...mine, personId: doc.personId, role: "user", at: { $lt: doc.at } }, { sort: { at: -1 }, limit: 1 })) : [];
    context = { text: open.text, question: asked?.text ?? null, title: open.title ?? null };
    if (b.messageId) await collection("messages").updateOne({ id: about }, { $set: { feedback: b.value } });
    // One opinion per reply: changing your mind replaces it.
    await collection("feedback").deleteMany({ ...mine, about });
    if (b.value < 0) await discard(doc.fp);
  }
  const note = clean(b.note, LIMITS.feedback);
  if (b.value === 0 || (!about && !note)) return res.json({ ok: true });
  await users.addText("feedback", { ...mine, about, kind: b.messageId ? "reply" : b.readingId ? "reading" : "app", value: b.value, reasons: b.reasons, model: doc?.model ?? null, lang: langOf(req.user.lang), status: "new" }, { ...context, note });
  await metric({ [b.value > 0 ? "liked" : "disliked"]: 1 });
  did(req.user, "gave feedback", { detail: b.value > 0 ? "liked it" : "something was off" });
  res.status(201).json({ ok: true });
});

router.post("/api/readings", talkLimit, async (req, res) => {
  const body = parse(z.object({ personId: z.uuid(), topicId: z.string().max(40), fresh: z.boolean().optional(), tz }), req.body);
  const topic = (await allTopics()).find((t) => t.id === body.topicId && t.enabled);
  if (!topic) throw new Stop(404, "topic", "That reading isn't available any more.");
  await stream(res, (emit) => reading(req.user, { ...body, topic }, emit));
});

router.get("/api/people/:id/readings", async (req, res) => {
  const rows = users.unsealAll(await collection("readings").find({ userId: req.user.id, personId: req.params.id }, { sort: { at: -1 }, limit: 50 }));
  res.json({ readings: rows.map(({ id, topicId, title, text, at }) => ({ id, topicId, title, text, at })) });
});
router.delete("/api/readings/:id", async (req, res) => {
  await collection("readings").deleteMany({ id: req.params.id, userId: req.user.id });
  res.json({ ok: true });
});

// --- what Anka remembers ---

router.get("/api/people/:id/memories", async (req, res) => {
  const rows = users.unsealAll(await collection("memories").find({ userId: req.user.id, personId: req.params.id }, { sort: { at: -1 } }));
  res.json({ memories: rows.map(({ id, text, at }) => ({ id, text, at })) });
});
router.patch("/api/memories/:id", async (req, res) => {
  const { text } = parse(z.object({ text: z.string().min(1, "Write something, or remove the note.").max(LIMITS.memory) }), req.body);
  const t = safeNote(text);
  if (!t) throw new Stop(422, "invalid", "That can't be saved as a note. Leave out numbers like phones or IDs.");
  await collection("memories").updateOne({ id: req.params.id, userId: req.user.id }, { $set: { sealed: seal(t, req.params.id), at: Date.now() } });
  res.json({ ok: true, text: t });
});
router.delete("/api/memories/:id", async (req, res) => {
  await collection("memories").deleteMany({ id: req.params.id, userId: req.user.id });
  res.json({ ok: true });
});

// --- reports (required for AI-generated content on Google Play) ---

router.post("/api/reports", limit(HOUR, 20, { by: "user" }), async (req, res) => {
  const body = parse(z.object({ messageId: z.uuid().optional(), readingId: z.uuid().optional(), reason: z.enum(["harmful", "offensive", "wrong", "private", "other"]), note: z.string().max(LIMITS.feedback).optional() }), req.body);
  const [name, refId] = body.messageId ? ["messages", body.messageId] : ["readings", body.readingId];
  const doc = refId && (await collection(name).findOne({ id: refId, userId: req.user.id }));
  if (!doc) throw new Stop(404, "missing", "That message no longer exists.");
  const [{ text }] = users.unsealAll([doc]);
  await users.addText("reports", { userId: req.user.id, reason: body.reason, source: name, status: "open" }, { text, note: clean(body.note, LIMITS.feedback) });
  await discard(doc.fp);
  await metric({ reports: 1 });
  did(req.user, "sent a report", { detail: body.reason });
  res.status(201).json({ ok: true });
});

export default router;
