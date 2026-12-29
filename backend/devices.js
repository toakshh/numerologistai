// Which accounts share a phone or a network.
//
// The app sends the identifier the phone gives this one app: on Android it stays
// the same after uninstalling and reinstalling, and changes on a factory reset.
// Only a keyed hash of it is stored. It is used for limits, abuse and account
// safety, and the Privacy Policy says so. It is never a way to sign in.

import crypto from "node:crypto";
import { config } from "./config.js";
import { collection } from "./db.js";
import { ipOf } from "./shield.js";

const key = crypto.createHmac("sha256", config.dataKey ?? "").update("device-v1").digest();
export function deviceOf(req) {
  const raw = req.get("x-device");
  return raw && /^[\w:.-]{8,100}$/.test(raw) ? crypto.createHmac("sha256", key).update(raw).digest("hex").slice(0, 32) : null;
}
export const label = (req) => String(req.get("x-device-info") ?? "").replace(/[^\p{L}\p{N} .,;()_+-]/gu, "").slice(0, 80);

const recent = new Map();
/** Notes that this account was used from this phone and network. At most every few hours each. */
export async function link(user, req) {
  const now = Date.now();
  const save = async (kind, value, extra) => {
    const id = `${user.id}|${kind}|${value}`;
    if (now - (recent.get(id) ?? 0) < 3 * 36e5) return;
    if (recent.size > 20_000) recent.clear();
    recent.set(id, now);
    const old = await collection("links").findOne({ id });
    await collection("links").updateOne({ id }, { $set: { userId: user.id, kind, value, lastAt: now, firstAt: old?.firstAt ?? now, ...extra }, $inc: { times: 1 } }, { upsert: true });
  };
  const device = deviceOf(req);
  await Promise.all([device && save("device", device, { label: label(req) }), save("network", ipOf(req), {})]).catch((e) => console.error("link", e.message));
}

const brief = (u) => ({ id: u.id, email: u.email ?? u.closedEmail ?? null, guest: Boolean(u.guest), suspended: Boolean(u.suspended), deletedAt: u.deletedAt ?? null, mergedInto: u.mergedInto ?? null });

/** Phones and networks for one account, each with the other accounts seen there. */
export async function linksOf(userId) {
  const mine = await collection("links").find({ userId }, { sort: { lastAt: -1 }, limit: 40 });
  if (!mine.length) return [];
  const all = await collection("links").find({ value: { $in: mine.map((l) => l.value) } }, { limit: 1000 });
  const ids = [...new Set(all.map((l) => l.userId).filter((id) => id !== userId))];
  const users = new Map((await collection("users").find({ id: { $in: ids } })).map((u) => [u.id, brief(u)]));
  return mine.map(({ kind, value, label: l, firstAt, lastAt, times }) => ({ kind, value, label: l, firstAt, lastAt, times, others: all.filter((x) => x.kind === kind && x.value === value && users.has(x.userId)).map((x) => users.get(x.userId)) }));
}
/** For a page of accounts: their latest phone, and how many other accounts it has. */
export async function devicesFor(userIds) {
  const rows = await collection("links").find({ userId: { $in: userIds }, kind: "device" }, { sort: { lastAt: -1 } });
  const all = await collection("links").find({ kind: "device", value: { $in: [...new Set(rows.map((r) => r.value))] } }, { limit: 5000 });
  const out = {};
  for (const r of rows) out[r.userId] ??= { value: r.value, label: r.label, others: new Set(all.filter((x) => x.value === r.value).map((x) => x.userId)).size - 1 };
  return out;
}
/** Phones used by more than one account in the last 30 days, busiest first. */
export async function sharedDevices() {
  const rows = await collection("links").find({ kind: "device", lastAt: { $gt: Date.now() - 30 * 864e5 } }, { sort: { lastAt: -1 }, limit: 5000 });
  const by = Map.groupBy(rows, (r) => r.value);
  const many = [...by.entries()].filter(([, l]) => l.length > 1).sort((a, b) => b[1].length - a[1].length).slice(0, 40);
  const users = new Map((await collection("users").find({ id: { $in: many.flatMap(([, l]) => l.map((x) => x.userId)) } })).map((u) => [u.id, brief(u)]));
  return many.map(([value, l]) => ({ value, label: l[0].label, lastAt: l[0].lastAt, accounts: l.map((x) => users.get(x.userId)).filter(Boolean) }));
}
export const _reset = () => recent.clear();
