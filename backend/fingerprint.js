// Saves AI credits by recognising work that has already been done.
//
// A fingerprint is a keyed hash of EVERY input that shaped a result: the person's
// details, the question or subject, Anka's notes, the period, the model and the
// instructions. It matches only when all of them are the same. So a saved result
// can only ever reach someone who supplied exactly the same details themselves,
// and nothing private to one person can surface for another.
//
// The hash is keyed, so a stolen database can't be searched for a name or a
// birth date by guessing.

import crypto from "node:crypto";
import { config } from "./config.js";
import { open, seal } from "./crypto.js";
import { collection } from "./db.js";
import { metric } from "./settings.js";

const key = crypto.createHmac("sha256", config.dataKey ?? "").update("fingerprint-v1").digest();
const DAY = 864e5;
const KEEP = { reading: 45 * DAY, chat: 2 * DAY };

/** Same data typed slightly differently is still the same data. */
function canonical(v) {
  if (typeof v === "string") return v.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ").replace(/[?!.\s]+$/, "");
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] !== undefined && v[k] !== null && v[k] !== "").map((k) => [k, canonical(v[k])]));
  return v;
}
export const fingerprint = (inputs) => crypto.createHmac("sha256", key).update(JSON.stringify(canonical(inputs))).digest("hex");

/** Everything about a person that the model sees. */
export const personInputs = (p, chart, selfPerson) => ({
  fullName: p.fullName, callName: p.callName, dob: p.dob, gender: p.gender, tradition: p.tradition, isSelf: p.isSelf, relation: p.relation,
  place: p.place, work: p.work, relationship: p.relationship, focus: p.focus, note: p.note, palm: p.palm, age: chart.age, reader: p.isSelf ? undefined : selfPerson?.callName || "the user",
});

export async function recall(fp) {
  const doc = await collection("results").findOne({ id: fp });
  if (!doc || doc.expiresAt <= Date.now()) return null;
  await collection("results").updateOne({ id: fp }, { $inc: { hits: 1 } });
  await metric({ reused: 1, tokensSaved: doc.tokens ?? 0 });
  return open(doc.sealed, fp);
}
export async function keep(fp, kind, userId, text, tokens) {
  await collection("results").updateOne({ id: fp }, { $set: { kind, userId, sealed: seal(text, fp), tokens, at: Date.now(), expiresAt: Date.now() + KEEP[kind], hits: 0 } }, { upsert: true });
}
/** Dropped when someone says a result was wrong, so it is never repeated. */
export const discard = (fp) => (fp ? collection("results").deleteMany({ id: fp }) : null);
