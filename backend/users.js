// Accounts, sessions and the people an account reads for.

import { collection } from "./db.js";
import crypto from "node:crypto";
import { codeHash, hashPassword, id, newCode, newToken, open, seal, sha256, verifyPassword } from "./crypto.js";

const SESSION_MS = 90 * 864e5;
const DAY = 864e5;

export const normalizeEmail = (e) => String(e ?? "").trim().toLowerCase();
export const userKey = (userId) => sha256(`user:${userId}`).slice(0, 24);
/** Change this whenever the terms or privacy policy change. Everyone is asked to accept again before their next message. */
export const TERMS_VERSION = "2026-12-4";
export const termsOk = (u) => u.termsVersion === TERMS_VERSION;

export const publicUser = (u) => ({ id: u.id, email: u.email ?? null, guest: Boolean(u.guest), createdAt: u.createdAt, lang: u.lang ?? "en", hasPassword: Boolean(u.passwordHash), termsOk: termsOk(u) });

export async function createGuest({ tz, lang = "en" }) {
  const now = Date.now();
  const user = { id: id(), email: null, guest: true, tz, lang, termsVersion: TERMS_VERSION, termsAt: now, createdAt: now, lastSeenAt: now, suspended: false };
  await collection("users").insertOne(user);
  return user;
}

export async function startSession(userId) {
  const token = newToken();
  await collection("sessions").insertOne({ id: sha256(token), userId, createdAt: Date.now(), expiresAt: Date.now() + SESSION_MS });
  const old = await collection("sessions").find({ userId }, { sort: { createdAt: -1 }, skip: 10 });
  if (old.length) await collection("sessions").deleteMany({ id: { $in: old.map((s) => s.id) } });
  return token;
}
export const endSession = (token) => collection("sessions").deleteMany({ id: sha256(token) });
export const endAllSessions = (userId) => collection("sessions").deleteMany({ userId });

export async function userByToken(token) {
  if (typeof token !== "string" || token.length < 32 || token.length > 100) return null;
  const s = await collection("sessions").findOne({ id: sha256(token) });
  if (!s || s.expiresAt <= Date.now()) return null;
  const user = await collection("users").findOne({ id: s.userId });
  if (!user || user.deletedAt || user.mergedInto) return null;
  if (Date.now() - user.lastSeenAt > 5 * 60_000) {
    await collection("users").updateOne({ id: user.id }, { $set: { lastSeenAt: Date.now() } });
    await collection("sessions").updateOne({ id: s.id }, { $set: { expiresAt: Date.now() + SESSION_MS } });
  }
  return user;
}

export const findByEmail = (email) => collection("users").findOne({ email: normalizeEmail(email) });

/** Turns a guest into a member in place, so nothing they said is lost. */
export async function makeMember(user, fields) {
  await collection("users").updateOne({ id: user.id }, { $set: { ...fields, guest: false, registeredAt: user.registeredAt ?? Date.now() } });
  return collection("users").findOne({ id: user.id });
}
/** The account for a verified Google identity, if there is one. Links by email the first time. */
export async function findByGoogle({ sub, email }) {
  const known = await collection("users").findOne({ googleId: sub });
  if (known) return known;
  const same = await findByEmail(email);
  // Safe to join: an email account only exists once its address has been confirmed.
  if (same && !same.googleId) await collection("users").updateOne({ id: same.id }, { $set: { googleId: sub } });
  return same && !same.googleId ? { ...same, googleId: sub } : null;
}

export async function checkLogin(email, password) {
  const user = await findByEmail(email);
  return (await verifyPassword(password, user?.passwordHash)) ? user : null;
}
export async function setPassword(user, password) {
  await collection("users").updateOne({ id: user.id }, { $set: { passwordHash: await hashPassword(password) } });
  await endAllSessions(user.id);
}

// --- emailed codes ---

const CODE_MS = 15 * 60_000, SENDS_PER_HOUR = 5, TRIES = 5;
const slot = (purpose, email) => sha256(`${purpose}:${email}`);
/** Starts or restarts a confirmation. Returns the code to send, or null if too many were sent. */
export async function startCode(purpose, email, extra = {}) {
  const key = slot(purpose, email), now = Date.now();
  const old = await collection("verifications").findOne({ id: key });
  const sends = (old?.sends ?? []).filter((t) => now - t < 36e5);
  if (sends.length >= SENDS_PER_HOUR) return null;
  const code = newCode();
  await collection("verifications").updateOne({ id: key }, { $set: { hash: codeHash(code, key), tries: 0, sends: [...sends, now], expiresAt: now + CODE_MS, extra } }, { upsert: true });
  return code;
}
/** Returns what was stored with the code, or null. Five wrong tries and it is spent. */
export async function useCode(purpose, email, code) {
  const key = slot(purpose, email);
  // Counted before it is checked, so guesses sent at the same moment all count.
  const v = await collection("verifications").bump({ id: key }, { $inc: { tries: 1 } });
  const good = v?.hash && v.expiresAt > Date.now() && v.tries <= TRIES && crypto.timingSafeEqual(Buffer.from(v.hash), Buffer.from(codeHash(code, key)));
  if (!good) return null;
  await collection("verifications").deleteMany({ id: key });
  return v.extra ?? {};
}

/**
 * What happens when someone deletes their account: it is closed, not erased.
 * They are signed out everywhere and can't get back in, the address is freed so
 * they can start again, and the console hides it unless asked.
 */
export async function closeUser(userId) {
  const u = await collection("users").findOne({ id: userId });
  if (!u || u.deletedAt) return;
  await endAllSessions(userId);
  for (const name of ["results", "pushTokens"]) await collection(name).deleteMany({ userId });
  await collection("users").updateOne({ id: userId }, { $set: { deletedAt: Date.now(), closedEmail: u.email ?? null, closedGoogleId: u.googleId ?? null }, $unset: { email: 1, googleId: 1, push: 1 } });
}
/** Brings a closed account back. False if its email now belongs to someone else. */
export async function reopenUser(userId) {
  const u = await collection("users").findOne({ id: userId });
  if (!u?.deletedAt) return true;
  if (u.closedEmail && (await findByEmail(u.closedEmail))) return false;
  if (u.closedGoogleId && (await collection("users").findOne({ googleId: u.closedGoogleId }))) return false;
  await collection("users").updateOne({ id: userId }, { $set: { ...(u.closedEmail ? { email: u.closedEmail } : {}), ...(u.closedGoogleId ? { googleId: u.closedGoogleId } : {}) }, $unset: { deletedAt: 1, closedEmail: 1, closedGoogleId: 1 } });
  return true;
}

const OWNED = ["sessions", "people", "palmPhotos", "messages", "memories", "readings", "usage", "reports", "feedback", "activity", "results", "links", "pushTokens", "inbox"];
/** Permanent. No API reaches this: only `npm run user:erase` and the optional retention period. */
export async function eraseUser(userId) {
  for (const name of OWNED) await collection(name).deleteMany({ userId });
  await collection("events").deleteMany({ userKey: userKey(userId) });
  await collection("users").deleteMany({ id: userId });
}

/** Signing in on a device that already has guest data brings that data along. */
export async function mergeGuest(guest, member) {
  const [mine, theirs] = await Promise.all([listPeople(member.id), listPeople(guest.id)]);
  const self = mine.find((p) => p.isSelf);
  const map = new Map();
  for (const p of theirs) {
    const same = mine.find((m) => m.dob === p.dob && m.fullName.trim().toLowerCase() === p.fullName.trim().toLowerCase());
    if (same) { map.set(p.id, same.id); await collection("people").deleteMany({ id: p.id }); continue; }
    map.set(p.id, p.id);
    await savePerson(member.id, { ...p, isSelf: p.isSelf && !self, relation: p.isSelf && self ? "Added on another device" : p.relation }, p);
  }
  for (const name of ["messages", "memories", "readings", "palmPhotos"]) {
    for (const d of await collection(name).find({ userId: guest.id })) {
      await collection(name).updateOne({ id: d.id }, { $set: { userId: member.id, personId: map.get(d.personId) ?? d.personId } });
    }
  }
  for (const name of ["pushTokens", "inbox"]) await collection(name).updateMany({ userId: guest.id }, { $set: { userId: member.id } });
  if (guest.push) await collection("users").updateOne({ id: member.id }, { $set: { push: true } });
  await endAllSessions(guest.id);
  await collection("users").updateOne({ id: guest.id }, { $set: { mergedInto: member.id } });
}

// --- people: personal details are sealed, only what queries need is in the clear ---

const SEALED = ["fullName", "callName", "dob", "gender", "relation", "place", "work", "relationship", "focus", "note", "summary", "followUp", "asks", "asksLang", "palm"];

export function unsealPerson(doc) {
  if (!doc) return null;
  const { sealed, ...rest } = doc;
  return { ...rest, ...open(sealed, doc.id) };
}
export async function listPeople(userId) {
  const docs = await collection("people").find({ userId, hiddenAt: null }, { sort: { createdAt: 1 } });
  return docs.map(unsealPerson).sort((a, b) => Number(b.isSelf) - Number(a.isSelf));
}
export const getPerson = async (userId, personId) => unsealPerson(await collection("people").findOne({ id: personId, userId, hiddenAt: null }));

export async function savePerson(userId, data, existing) {
  const now = Date.now();
  const doc = { id: existing?.id ?? id(), userId, isSelf: Boolean(data.isSelf), tradition: data.tradition, memoryOn: data.memoryOn ?? true, createdAt: existing?.createdAt ?? now, updatedAt: now };
  doc.sealed = seal(Object.fromEntries(SEALED.filter((k) => data[k] !== undefined && data[k] !== "").map((k) => [k, data[k]])), doc.id);
  if (existing) await collection("people").updateOne({ id: doc.id }, { $set: doc });
  else await collection("people").insertOne(doc);
  return unsealPerson(doc);
}
export const publicPerson = ({ userId, summary, followUp, asks, asksLang, ...p }) => p;

/**
 * Clearing a chat, or removing a person, takes it out of the app. The messages
 * stay on the server, marked, and the console shows them as deleted. Anka can no
 * longer see them either. Notes are really erased.
 */
export async function hideThread(userId, personId) {
  const now = Date.now();
  await collection("messages").updateMany({ userId, personId, hiddenAt: null }, { $set: { hiddenAt: now } });
}
export async function removePerson(userId, personId) {
  await hideThread(userId, personId);
  await collection("memories").deleteMany({ userId, personId });
  await collection("people").updateOne({ id: personId, userId }, { $set: { hiddenAt: Date.now() } });
}

/** Sealed content is either plain text or { text, help }. Care messages are never marked in the clear. */
const unwrap = (v) => (typeof v === "string" ? { text: v } : v);
export const unsealAll = (docs) => docs.map(({ sealed, ...d }) => ({ ...d, ...unwrap(open(sealed, d.id)) }));
let clock = 0;
export async function addText(name, fields, value) {
  // Strictly increasing, so two messages saved together never swap places.
  clock = Math.max(Date.now(), clock + 1);
  const doc = { id: id(), at: clock, ...fields };
  doc.sealed = seal(value, doc.id);
  await collection(name).insertOne(doc);
  return { ...doc, ...unwrap(value) };
}
