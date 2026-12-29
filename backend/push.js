// Sends to phones through Firebase Cloud Messaging, which is free and reaches
// both Android and iPhone. Without FIREBASE_SERVICE_ACCOUNT nothing is pushed
// and people see their notifications inside the app.

import { JWT } from "google-auth-library";
import { config } from "./config.js";
import { open, seal, sha256 } from "./crypto.js";
import { collection } from "./db.js";

export const canPush = () => Boolean(config.firebase);

let auth;
const real = {
  post: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(15_000) }),
  token: async () => { auth ??= new JWT({ email: config.firebase.email, key: config.firebase.key, scopes: ["https://www.googleapis.com/auth/firebase.messaging"] }); return (await auth.getAccessToken()).token; },
  nap: (ms) => new Promise((r) => setTimeout(r, ms)),
};
let line = real;
export const setPushLine = (l) => { line = l ? { ...real, ...l } : real; }; // tests only

/** Google refused the server itself, so trying more phones is pointless. */
export class PushRefused extends Error {}

const TRIES = 3;
/** Returns "sent", "gone" (that phone no longer has the app) or "failed". */
export async function push(token, { title, body, image, data, tag }, { dry = false } = {}) {
  const message = {
    token, data, notification: { title, body, ...(image ? { image } : {}) },
    android: { priority: "HIGH", ttl: "43200s", notification: { channel_id: "anka", tag } },
    apns: { headers: { "apns-collapse-id": tag.slice(0, 64), "apns-expiration": String(Math.floor(Date.now() / 1000) + 43_200) }, payload: { aps: { sound: "default", "mutable-content": 1 } }, ...(image ? { fcm_options: { image } } : {}) },
  };
  for (let n = 1; ; n++) {
    let res;
    try {
      res = await line.post(`https://fcm.googleapis.com/v1/projects/${config.firebase.project}/messages:send`, { method: "POST", headers: { Authorization: `Bearer ${await line.token()}`, "Content-Type": "application/json" }, body: JSON.stringify({ message, ...(dry ? { validate_only: true } : {}) }) });
    } catch (e) {
      if (/invalid_grant|private key|DECODER|unsupported/i.test(e.message)) throw new PushRefused("The Firebase key was refused.");
      if (n >= TRIES) return "failed";
      await line.nap(1000 * 2 ** n); continue;
    }
    if (res.ok) return "sent";
    const { error = {} } = await res.json().catch(() => ({}));
    const code = error.details?.find((d) => d.errorCode)?.errorCode;
    if (code === "UNREGISTERED" || code === "SENDER_ID_MISMATCH" || (res.status === 400 && /registration token/i.test(error.message ?? ""))) return "gone";
    if (res.status === 401 || res.status === 403 || res.status === 404) throw new PushRefused(`Firebase refused the server (${res.status}). Check that the key belongs to this project and that Cloud Messaging is on.`);
    if ((res.status !== 429 && res.status < 500) || n >= TRIES) { console.warn("push", res.status, String(error.message ?? "").slice(0, 120)); return "failed"; }
    await line.nap(Math.min(Number(res.headers?.get?.("retry-after")) * 1000 || 1000 * 2 ** n, 60_000));
  }
}

// --- phones: a phone belongs to whoever signed in on it last ---

export async function addPhone(user, token, platform) {
  const id = sha256(token);
  await collection("pushTokens").updateOne({ id }, { $set: { userId: user.id, platform, sealed: seal(token, id), at: Date.now() } }, { upsert: true });
  // Four phones is plenty. The oldest makes way.
  const extra = await collection("pushTokens").find({ userId: user.id }, { sort: { at: -1 }, skip: 4 });
  if (extra.length) await collection("pushTokens").deleteMany({ id: { $in: extra.map((p) => p.id) } });
  if (!user.push) await collection("users").updateOne({ id: user.id }, { $set: { push: true } });
}
/** Forgets one phone, or all of someone's. */
export async function dropPhone(userId, token) {
  await collection("pushTokens").deleteMany(token ? { userId, id: sha256(token) } : { userId });
  if (!(await collection("pushTokens").count({ userId }))) await collection("users").updateOne({ id: userId }, { $set: { push: false } });
}
export async function phonesOf(userIds) {
  const out = new Map();
  for (const p of await collection("pushTokens").find({ userId: { $in: userIds } })) out.set(p.userId, [...(out.get(p.userId) ?? []), { id: p.id, token: open(p.sealed, p.id) }]);
  return out;
}
