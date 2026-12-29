// The admin console's API. Cookie session, password plus one-time code, and an
// audit trail. Administrators can read conversations, so every time one is
// opened it is written to the log with who opened it.

import express from "express";
import path from "node:path";
import { z } from "zod";
import { ROOT, config, isProd } from "../config.js";
import { Stop } from "../conversation.js";
import { newToken, sha256, verifyPassword, verifyTotp, open, id } from "../crypto.js";
import { collection } from "../db.js";
import { audienceSchema, changeNotice, noticeSchema, reach, sample, saveNotice, savePicture } from "../notices.js";
import { canPush } from "../push.js";
import { wake } from "../sender.js";
import { getSettings, saveSettings, utcDay } from "../settings.js";
import { allTopics, saveTopic } from "../topics.js";
import { buildChart } from "../engine/index.js";
import { listModels } from "../brain/adapters.js";
import { tryModel } from "../brain/model.js";
import { explain } from "../brain/explain.js";
import { checkKey, fillGaps, hasStarters, suggest, useProvider } from "../brain/starters.js";
import { PROVIDERS, aiUrl, connection, describe, forgetKey, modelRef, saveProvider, split, usable } from "../brain/providers.js";
import { devicesFor, linksOf, sharedDevices } from "../devices.js";
import { endAllSessions, closeUser, reopenUser, unsealAll, unsealPerson } from "../users.js";
import { block, flushAttacks, ipOf, limit, loadBlocks, strike, unblock } from "../shield.js";
import { email, parse } from "./http.js";

const router = express.Router();
const COOKIE = isProd ? "__Host-nai_admin" : "nai_admin";
const ABSOLUTE = 8 * 36e5;
const IDLE = 30 * 60_000;
const LOCK_AFTER = 5;
const LOCK_FOR = 15 * 60_000;

const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(maxAge / 1000)}${isProd ? "; Secure" : ""}`;
const readCookie = (req) => (req.get("cookie") || "").split(/;\s*/).map((c) => c.split("=")).find(([k]) => k === COOKIE)?.[1];
export const audit = (admin, action, detail = {}, req) => collection("audit").insertOne({ id: id(), at: Date.now(), admin: admin?.email ?? "unknown", action, detail, ip: req?.ip });

const api = express.Router();
const ALLOWED = (process.env.ADMIN_IPS || "").split(",").map((s) => s.trim()).filter(Boolean);
api.use((req, _res, next) => {
  if (ALLOWED.length && !ALLOWED.includes(req.ip)) { strike(ipOf(req), "admin", { path: req.path }); throw new Stop(404, "missing", "Not found"); }
  next();
});
api.use(limit(60_000, 150));
// SameSite=Strict plus a custom header that cross-site forms can't send.
api.use((req, _res, next) => {
  if (req.method !== "GET" && req.get("x-requested-with") !== "nai-admin") { strike(ipOf(req), "csrf", { path: req.path }); throw new Stop(403, "csrf", "Request blocked."); }
  next();
});
api.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });

api.post("/login", limit(15 * 60_000, 20), async (req, res) => {
  const body = parse(z.object({ email, password: z.string().min(1, "Enter your password.").max(200), code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code.") }), req.body);
  const admin = await collection("admins").findOne({ email: body.email });
  if (admin?.lockedUntil > Date.now()) { await audit({ email: body.email }, "login.locked", {}, req); throw new Stop(429, "locked", "Too many tries. Wait 15 minutes."); }
  const okPassword = await verifyPassword(body.password, admin?.passwordHash);
  const step = okPassword ? verifyTotp(open(admin.totp, admin.id), body.code, admin.lastStep ?? 0) : null;
  if (!step) {
    if (admin) {
      const fails = (admin.fails ?? 0) + 1;
      await collection("admins").updateOne({ id: admin.id }, { $set: fails >= LOCK_AFTER ? { fails: 0, lockedUntil: Date.now() + LOCK_FOR } : { fails } });
    }
    await audit({ email: body.email }, "login.failed", {}, req);
    strike(ipOf(req), "admin", { path: "/admin/login" });
    throw new Stop(401, "wrong", "Those details don't match.");
  }
  await collection("admins").updateOne({ id: admin.id }, { $set: { fails: 0, lockedUntil: 0, lastStep: step, lastLoginAt: Date.now() } });
  const token = newToken();
  await collection("adminSessions").insertOne({ id: sha256(token), adminId: admin.id, createdAt: Date.now(), usedAt: Date.now(), ip: req.ip, agent: String(req.get("user-agent") ?? "").slice(0, 120) });
  await audit(admin, "login", {}, req);
  res.set("Set-Cookie", cookie(token, ABSOLUTE)).json({ email: admin.email });
});

api.use(async (req, _res, next) => {
  const token = readCookie(req);
  const s = token && (await collection("adminSessions").findOne({ id: sha256(token) }));
  const now = Date.now();
  if (!s || now - s.createdAt > ABSOLUTE || now - s.usedAt > IDLE) {
    if (s) await collection("adminSessions").deleteMany({ id: s.id });
    throw new Stop(401, "signin", "Please sign in.");
  }
  req.admin = await collection("admins").findOne({ id: s.adminId });
  if (!req.admin) throw new Stop(401, "signin", "Please sign in.");
  req.adminSession = s.id;
  await collection("adminSessions").updateOne({ id: s.id }, { $set: { usedAt: now } });
  next();
});

api.get("/me", (req, res) => res.json({ email: req.admin.email }));
api.post("/logout", async (req, res) => {
  await collection("adminSessions").deleteMany({ id: req.adminSession });
  await audit(req.admin, "logout", {}, req);
  res.set("Set-Cookie", cookie("", 0)).json({ ok: true });
});

// USD per million tokens [input, cached, output], from the providers' own pages,
// Dec 2026. Models not listed are counted in tokens and marked "+" in the total.
const PRICES = {
  "openai~gpt-5_5": [5, 0.5, 30], "openai~gpt-6_1-terra": [1, 0.05, 5], "openai~gpt-6_2-sol": [2, 0.1, 10], "openai~gpt-6-luna": [0.1, 0.01, 0.5], "openai~gpt-5_4": [2.5, 0.25, 15], "openai~gpt-5_4-mini": [0.75, 0.075, 4.5],
  "anthropic~claude-opus-5-6": [4, 0.2, 20], "anthropic~claude-sonnet-5-6": [2, 0.1, 10], "anthropic~claude-fable-5-2": [8, 0.2, 40], "anthropic~claude-haiku-5-5": [0.1, 0.1, 0.5],
};
function cost(models = {}) {
  let total = 0, unknown = false;
  for (const [m, t] of Object.entries(models)) {
    const p = PRICES[m];
    if (!p) { unknown ||= m !== "stub" && !m.startsWith("ollama~"); continue; }
    total += ((t.input ?? 0) * p[0] + (t.cached ?? 0) * p[1] + (t.output ?? 0) * p[2]) / 1e6;
  }
  return { usd: Math.round(total * 100) / 100, partial: unknown };
}

/** Closed and merged accounts stay out of every list and count unless asked for by name. */
const OPEN = { deletedAt: null, mergedInto: null };
const LISTS = { all: OPEN, members: { ...OPEN, guest: false }, guests: { ...OPEN, guest: true }, paused: { ...OPEN, suspended: true }, deleted: { deletedAt: { $gt: 0 } } };

api.get("/overview", async (_req, res) => {
  const since = utcDay(Date.now() - 29 * 864e5);
  const users = collection("users");
  const [rows, members, guests, active, suspended, openReports, closed] = await Promise.all([
    collection("metrics").find({ id: { $gte: since } }, { sort: { id: 1 } }),
    users.count({ ...OPEN, guest: false }), users.count({ ...OPEN, guest: true }), users.count({ ...OPEN, lastSeenAt: { $gt: Date.now() - 7 * 864e5 } }), users.count({ ...OPEN, suspended: true }),
    collection("reports").count({ status: "open" }), users.count({ deletedAt: { $gt: 0 } }),
  ]);
  const byDay = new Map(rows.map((r) => [r.id, r]));
  const days = Array.from({ length: 30 }, (_, i) => {
    const day = utcDay(Date.now() - (29 - i) * 864e5);
    const r = byDay.get(day) ?? {};
    return { day, chats: r.chats ?? 0, readings: r.readings ?? 0, guests: r.guests ?? 0, members: r.members ?? 0, errors: r.errors ?? 0, tokens: r.tokens ?? 0, liked: r.liked ?? 0, disliked: r.disliked ?? 0, numbersCorrected: r.numbersCorrected ?? 0, reused: r.reused ?? 0, tokensSaved: r.tokensSaved ?? 0, attacks: r.attacks ?? 0, blocks: r.blocks ?? 0, safety: r.safety ?? {}, cost: cost(r.models) };
  });
  res.json({ totals: { members, guests, active, suspended, openReports, closed }, days, settings: await getSettings(), silent: await silenced() });
});
/** Says so when neither the chat model nor its stand-in can answer, because of their keys. */
async function silenced() {
  const s = await getSettings(), all = await describe(), of = (ref) => all.find((p) => p.id === split(ref).provider), two = [of(s.chatModel), of(s.backupModel)];
  return two.every((p) => p && (p.check?.ok === false || !(p.key || p.keyless))) ? `${two[0].name}: ${two[0].check?.says || "There is no key for it."}` : "";
}

const publicRow = (u) => ({ id: u.id, email: u.email ?? u.closedEmail ?? null, guest: u.guest, suspended: u.suspended, createdAt: u.createdAt, lastSeenAt: u.lastSeenAt, deletedAt: u.deletedAt ?? null, mergedInto: u.mergedInto ?? null });
api.get("/users", async (req, res) => {
  const q = String(req.query.q ?? "").trim().toLowerCase().slice(0, 200);
  const page = Math.max(0, Number(req.query.page) || 0);
  const list = Object.hasOwn(LISTS, req.query.list) ? req.query.list : "all";
  // Exact match only: an admin looks someone up, they don't browse addresses.
  const who = q ? (q.includes("@") ? { [list === "deleted" ? "closedEmail" : "email"]: q } : { id: q }) : {};
  const rows = await collection("users").find({ ...LISTS[list], ...who }, { sort: list === "deleted" ? { deletedAt: -1 } : { lastSeenAt: -1 }, skip: page * 25, limit: 26 });
  const shown = rows.slice(0, 25), devices = await devicesFor(shown.map((u) => u.id));
  res.json({ users: shown.map((u) => ({ ...publicRow(u), device: devices[u.id] ?? null })), more: rows.length > 25 });
});
api.get("/users/:id", async (req, res) => {
  const u = await collection("users").findOne({ id: req.params.id });
  if (!u) throw new Stop(404, "missing", "No such user.");
  const mine = { userId: u.id };
  const [people, messages, readings, memories, palms, usage, reports] = await Promise.all([...["people", "messages", "readings", "memories", "palmPhotos"].map((n) => collection(n).count(mine)), collection("usage").find({ ...mine, at: { $gt: Date.parse(utcDay()) } }), collection("reports").count(mine)]);
  const sum = (k) => usage.reduce((t, x) => t + (x[k] ?? 0), 0);
  res.json({ user: publicRow(u), counts: { people, messages, readings, memories, reports, palms }, today: { chat: sum("chat"), reading: sum("reading") }, links: await linksOf(u.id) });
});
// There is no way to erase an account from here, on purpose. Closing hides it and can be undone.
api.post("/users/:id/:action", async (req, res) => {
  const { id: userId, action } = req.params;
  const u = await collection("users").findOne({ id: userId });
  if (!u) throw new Stop(404, "missing", "No such user.");
  if (action === "suspend") { await collection("users").updateOne({ id: userId }, { $set: { suspended: true } }); await endAllSessions(userId); }
  else if (action === "restore") await collection("users").updateOne({ id: userId }, { $set: { suspended: false } });
  else if (action === "signout") await endAllSessions(userId);
  else if (action === "reset-limits") await collection("usage").deleteMany({ userId });
  else if (action === "close") await closeUser(userId);
  else if (action === "reopen") { if (!(await reopenUser(userId))) throw new Stop(409, "taken", "Their email now belongs to a newer account."); }
  else throw new Stop(404, "missing", "Unknown action.");
  await audit(req.admin, `user.${action}`, { userId }, req);
  res.json({ ok: true });
});

api.get("/topics", async (_req, res) => res.json({ topics: await allTopics() }));
api.put("/topics/:id", async (req, res) => {
  const t = await saveTopicChecked({ ...req.body, id: req.params.id });
  await audit(req.admin, "topic.save", { id: t.id, enabled: t.enabled, access: t.access }, req);
  res.json({ topic: t });
});
async function saveTopicChecked(body) {
  try { return await saveTopic(body); } catch (e) { throw e instanceof z.ZodError ? new Stop(422, "invalid", `${e.issues[0].path.join(".")}: ${e.issues[0].message}`) : e; }
}

api.get("/settings", async (_req, res) => res.json({ settings: await getSettings() }));
/** A model whose key fails, or was never tried, would leave Anka silent. So the key is tried before the change. */
async function mustWork(refs) {
  for (const id of new Set(refs.filter((r) => modelRef.safeParse(r).success).map((r) => split(r).provider))) {
    const p = (await describe()).find((x) => x.id === id);
    if (p.check?.ok) continue;
    const check = await checkKey(id);
    if (!check.ok) throw new Stop(422, "key", `Not saved. ${p.name}: ${check.says}`);
  }
}
api.patch("/settings", async (req, res) => {
  let next;
  await mustWork(Object.entries(req.body ?? {}).filter(([k]) => k.endsWith("Model")).map(([, v]) => v));
  try { next = await saveSettings(req.body ?? {}); } catch (e) { throw e instanceof z.ZodError ? new Stop(422, "invalid", `${e.issues[0].path.join(".")}: ${e.issues[0].message}`) : e; }
  await audit(req.admin, "settings.save", req.body, req);
  res.json({ settings: next });
});

api.get("/reports", async (req, res) => {
  const status = req.query.status === "closed" ? "closed" : "open";
  const rows = unsealAll(await collection("reports").find({ status }, { sort: { at: -1 }, limit: 100 }));
  if (rows.length) await audit(req.admin, "reports.view", { count: rows.length }, req);
  res.json({ reports: rows });
});
api.post("/reports/:id/close", async (req, res) => {
  await collection("reports").updateOne({ id: req.params.id }, { $set: { status: "closed", closedAt: Date.now() } });
  await audit(req.admin, "report.close", { id: req.params.id }, req);
  res.json({ ok: true });
});

// --- conversations, including those cleared from the app ---

api.get("/users/:id/conversations", async (req, res) => {
  const mine = { userId: req.params.id };
  const [people, messages] = await Promise.all([collection("people").find(mine, { sort: { createdAt: 1 } }), collection("messages").find(mine, { sort: { at: -1 }, limit: 5000 })]);
  res.json({ conversations: people.map((p) => {
    const own = messages.filter((m) => m.personId === p.id), { fullName, callName, relation } = unsealPerson(p);
    return { personId: p.id, name: callName || fullName, relation: p.isSelf ? null : relation ?? null, isSelf: p.isSelf, removedAt: p.hiddenAt ?? null, messages: own.length, deleted: own.filter((m) => m.hiddenAt).length, lastAt: own[0]?.at ?? null };
  }).filter((c) => c.messages) });
});
api.get("/users/:id/conversations/:personId", async (req, res) => {
  const { id: userId, personId } = req.params, before = Number(req.query.before) || undefined;
  const rows = unsealAll(await collection("messages").find({ userId, personId, ...(before ? { at: { $lt: before } } : {}) }, { sort: { at: -1 }, limit: 100 }));
  await audit(req.admin, "conversation.open", { userId }, req);
  res.json({ messages: rows.reverse().map(({ id: _id, role, text, at, hiddenAt, feedback, model, help }) => ({ id: _id, role, text, at, deletedAt: hiddenAt ?? null, feedback: feedback ?? 0, model: model ?? null, help: Boolean(help) })), more: rows.length === 100 });
});

/** The processed palm photos and what was noted with them. Opening them is logged, like a conversation. */
api.get("/users/:id/palm", async (req, res) => {
  const mine = { userId: req.params.id }, [doc] = unsealAll(await collection("palmPhotos").find(mine, { sort: { at: -1 }, limit: 1 }));
  if (!doc) return res.json({ palm: null });
  await audit(req.admin, "palm.open", mine, req);
  const person = await collection("people").findOne({ id: doc.personId, ...mine });
  res.json({ palm: { at: doc.at, device: doc.device, photos: doc.photos, seen: person ? unsealPerson(person).palm ?? null : null } });
});

// --- feedback ---

api.get("/feedback", async (req, res) => {
  const q = {};
  if (req.query.value === "liked") q.value = 1;
  if (req.query.value === "wrong") q.value = -1;
  if (["new", "done"].includes(req.query.status)) q.status = req.query.status;
  if (Number(req.query.before)) q.at = { $lt: Number(req.query.before) };
  const [rows, month] = await Promise.all([collection("feedback").find(q, { sort: { at: -1 }, limit: 40 }), collection("feedback").find({ at: { $gt: Date.now() - 30 * 864e5 } }, { limit: 5000 })]);
  const tally = (key) => { const out = {}; for (const f of month) for (const k of [key(f)].flat().filter(Boolean)) { out[k] ??= { liked: 0, wrong: 0 }; out[k][f.value > 0 ? "liked" : "wrong"]++; } return out; };
  if (rows.length) await audit(req.admin, "feedback.view", { count: rows.length }, req);
  res.json({ feedback: unsealAll(rows), more: rows.length === 40, totals: { liked: month.filter((f) => f.value > 0).length, wrong: month.filter((f) => f.value < 0).length }, reasons: tally((f) => f.reasons), models: tally((f) => f.model), languages: tally((f) => f.lang) });
});
api.post("/feedback/:id/done", async (req, res) => {
  await collection("feedback").updateOne({ id: req.params.id }, { $set: { status: "done" } });
  res.json({ ok: true });
});

// --- AI services and models ---

api.get("/ai", async (_req, res) => {
  const s = await getSettings();
  res.json({ providers: (await describe()).map((p) => ({ ...p, suggested: suggest(p.id) })), roles: { chatModel: s.chatModel, readingModel: s.readingModel, notesModel: s.notesModel, backupModel: s.backupModel, palmModel: s.palmModel, palmCheckModel: s.palmCheckModel } });
});
const known = (id) => { if (!Object.hasOwn(PROVIDERS, id)) throw new Stop(404, "missing", "Unknown provider."); return id; };
api.put("/ai/providers/:id", async (req, res) => {
  const id = known(req.params.id);
  const body = parse(z.object({ key: z.string().trim().min(8, "That key looks too short.").max(500).optional(), url: aiUrl.optional() }), req.body);
  if (body.url && !PROVIDERS[id].ownUrl) throw new Stop(422, "invalid", "This provider's address is fixed.");
  await saveProvider(id, body);
  await audit(req.admin, "ai.provider.save", { provider: id, key: body.key ? "changed" : "unchanged", ...(body.url ? { url: body.url } : {}) }, req);
  const check = await checkKey(id), filled = check.ok ? await fillGaps(id) : {};
  if (Object.keys(filled).length) await audit(req.admin, "ai.models.set", { ...filled }, req);
  res.json({ check, filled });
});
api.post("/ai/providers/:id/check", limit(60_000, 20), async (req, res) => res.json({ check: await checkKey(known(req.params.id)) }));
api.post("/ai/providers/:id/use", async (req, res) => {
  const id = known(req.params.id), { as } = parse(z.object({ as: z.enum(["all", "backup"]) }), req.body);
  if (!hasStarters(id)) throw new Stop(422, "invalid", "There are no suggestions for this one. Choose a model above.");
  // Never hand Anka over to a key that doesn't work.
  const check = await checkKey(id);
  if (!check.ok) throw new Stop(422, "key", `Nothing was changed. ${check.says}`);
  const roles = await useProvider(id, as);
  await audit(req.admin, "ai.models.set", { ...roles }, req);
  const eyes = (await getSettings()).palmCheckModel;
  res.json({ roles, note: as === "all" && !roles.palmCheckModel && !(await usable(eyes.split("/")[0])) ? "Palm photos need a second model that can see pictures. Choose one from another provider under \"Palm photos, second look\"." : "" });
});
api.post("/ai/providers/:id/forget", async (req, res) => {
  await forgetKey(known(req.params.id));
  await audit(req.admin, "ai.provider.forget", { provider: req.params.id }, req);
  res.json({ ok: true });
});
api.get("/ai/providers/:id/models", async (req, res) => {
  const c = await connection(known(req.params.id));
  if (!c.key && !c.keyless) throw new Stop(422, "key", "Add a key first.");
  if (c.speaks === "chat" && !c.url) throw new Stop(422, "url", "Add an address first.");
  // When the list can't be read, the suggestions still can be chosen, along with the reason.
  try { const models = await listModels(c); res.json({ models, suggested: suggest(c.id, models), problem: c.cloud ? "This is a Google Cloud key. Google doesn't list its models, so type a name to use one that isn't here." : "" }); } catch (e) { res.json({ models: [], suggested: suggest(c.id), problem: explain(e, { id: c.id }) }); }
});
api.post("/ai/try", limit(60_000, 10), async (req, res) => {
  const { model } = parse(z.object({ model: modelRef }), req.body);
  const person = { fullName: "Anka Example", dob: "1990-01-01", tradition: "indian" }, today = utcDay();
  try { res.json(await tryModel(model, { person, chart: buildChart(person, today), today })); } catch (e) { const { provider: id, model: m } = split(model); throw new Stop(502, "provider", explain(e, { id, model: m })); }
});

// --- security ---

api.get("/security", async (req, res) => {
  await flushAttacks();
  await loadBlocks(true);
  const now = Date.now(), day = now - 864e5;
  const [recent, blocks, sessions, admins, metrics, devices] = await Promise.all([
    collection("attacks").find({ at: { $gt: now - 7 * 864e5 } }, { sort: { at: -1 }, limit: 2000 }),
    collection("blocks").find({ until: { $gt: now } }, { sort: { at: -1 }, limit: 200 }),
    collection("adminSessions").find({ usedAt: { $gt: now - IDLE } }, { sort: { usedAt: -1 } }),
    collection("admins").find(),
    collection("metrics").find({ id: { $gte: utcDay(now - 13 * 864e5) } }),
    sharedDevices(),
  ]);
  const real = recent.filter((a) => a.type !== "blocked");
  const byIp = new Map();
  for (const a of recent) {
    const row = byIp.get(a.ip) ?? { ip: a.ip, total: 0, turnedAway: 0, types: {}, last: 0, path: "" };
    if (a.type === "blocked") row.turnedAway += a.n; else { row.total += a.n; row.types[a.type] = (row.types[a.type] ?? 0) + a.n; }
    if (a.at > row.last) { row.last = a.at; row.path = a.path || row.path; }
    byIp.set(a.ip, row);
  }
  const kinds = {};
  for (const a of real) if (a.at > day) kinds[a.type] = (kinds[a.type] ?? 0) + a.n;
  const who = new Map(admins.map((a) => [a.id, a.email]));
  const perDay = new Map(metrics.map((m) => [m.id, m]));
  res.json({
    shieldUp: (await getSettings()).shieldUp, kinds,
    days: Array.from({ length: 14 }, (_, i) => { const d = utcDay(now - (13 - i) * 864e5); return { day: d, attacks: perDay.get(d)?.attacks ?? 0, blocks: perDay.get(d)?.blocks ?? 0 }; }),
    sources: [...byIp.values()].filter((r) => r.total || r.turnedAway).sort((a, b) => b.last - a.last).slice(0, 60),
    devices, recent: real.slice(0, 60).map(({ id: _id, ...a }) => a),
    blocks: blocks.map(({ id: ip, ...b }) => ({ ip, ...b })),
    sessions: sessions.map((s) => ({ key: s.id.slice(0, 16), email: who.get(s.adminId), ip: s.ip, agent: s.agent, createdAt: s.createdAt, usedAt: s.usedAt, current: s.id === req.adminSession })),
  });
});
api.post("/security/block", async (req, res) => {
  const { ip, hours } = parse(z.object({ ip: z.string().trim().min(3).max(60).regex(/^([\da-f.:/]+|device:[\da-f]{32})$/i, "That isn't a network address or a device."), hours: z.number().min(1).max(8760) }), req.body);
  if (ip === ipOf(req)) throw new Stop(422, "invalid", "That's your own address. You'd lock yourself out.");
  await block(ip, hours * 36e5, { reason: "by hand", by: req.admin.email });
  await audit(req.admin, "ip.block", { ip, hours }, req);
  res.json({ ok: true });
});
api.post("/security/unblock", async (req, res) => {
  const { ip } = parse(z.object({ ip: z.string().max(60) }), req.body);
  await unblock(ip);
  await audit(req.admin, "ip.unblock", { ip }, req);
  res.json({ ok: true });
});
api.post("/security/sessions/:key/end", async (req, res) => {
  const all = await collection("adminSessions").find();
  const ids = all.filter((s) => s.id.startsWith(req.params.key) && req.params.key.length === 16).map((s) => s.id);
  if (ids.length) await collection("adminSessions").deleteMany({ id: { $in: ids } });
  await audit(req.admin, "admin.session.end", {}, req);
  res.json({ ok: true });
});

// --- notifications ---

const brief = (r) => r && { id: r.id, on: r.on, status: r.status, people: r.people, phones: r.phones, failed: r.failed, seen: r.seen, missed: r.missed, problem: r.problem, startedAt: r.startedAt, finishedAt: r.finishedAt, createdAt: r.createdAt, waiting: r.status === "open" ? r.parts.filter((p) => !p.done).length : 0, nextAt: r.nextAt };
const noticeOf = async (id) => { const n = await collection("notices").findOne({ id, hiddenAt: null }); if (!n) throw new Stop(404, "missing", "That notification no longer exists."); return n; };
const noticeBody = (body) => { const r = noticeSchema.safeParse(body ?? {}); if (!r.success) throw new Stop(422, "invalid", r.error.issues[0].message); return r.data; };
const originOf = (req) => config.selfUrl || `${req.protocol}://${req.get("host")}`;

api.get("/notices", async (_req, res) => {
  const rows = await collection("notices").find({ hiddenAt: null }, { sort: { createdAt: -1 }, limit: 100 });
  const last = await Promise.all(rows.map((n) => collection("noticeRuns").find({ noticeId: n.id }, { sort: { createdAt: -1 }, limit: 1 })));
  const s = await getSettings();
  res.json({ notices: rows.map(({ origin, ...n }, i) => ({ ...n, last: brief(last[i][0]) ?? null })), push: canPush(), rate: s.noticeRate, sample: sample(), all: await reach({ kind: "everyone" }) });
});
api.get("/notices/:id", async (req, res) => {
  const { origin, ...n } = await noticeOf(req.params.id);
  const runs = await collection("noticeRuns").find({ noticeId: n.id }, { sort: { createdAt: -1 }, limit: 30 });
  const people = n.audience.kind === "people" ? await collection("users").find({ id: { $in: n.audience.userIds } }) : [];
  res.json({ notice: n, runs: runs.map(brief), people: people.map(publicRow) });
});
api.post("/notices/reach", async (req, res) => {
  const r = audienceSchema.safeParse(req.body?.audience);
  res.json(r.success ? await reach(r.data) : { people: 0, phones: 0 });
});
/** Turns pasted emails and IDs into people, and says which it couldn't find. */
api.post("/notices/find", async (req, res) => {
  const { list } = parse(z.object({ list: z.string().max(25_000) }), req.body);
  const asked = [...new Set(list.toLowerCase().split(/[\s,;]+/).filter(Boolean))].slice(0, 500);
  const find = (key, values) => (values.length ? collection("users").find({ ...OPEN, [key]: { $in: values } }) : []);
  const found = (await Promise.all([find("email", asked.filter((x) => x.includes("@"))), find("id", asked.filter((x) => !x.includes("@")))])).flat();
  const have = new Set(found.flatMap((u) => [u.id, u.email]));
  res.json({ people: found.map(publicRow), missing: asked.filter((x) => !have.has(x)) });
});
const sending = limit(60_000, 20);
api.post("/notices", sending, async (req, res) => {
  const n = await saveNotice(noticeBody(req.body), { by: req.admin.email, origin: originOf(req) });
  await audit(req.admin, "notice.create", { id: n.id, title: n.title, to: n.audience.kind, when: n.when.repeat }, req);
  wake();
  res.status(201).json({ id: n.id });
});
api.put("/notices/:id", sending, async (req, res) => {
  const old = await noticeOf(req.params.id), body = noticeBody(req.body);
  if (!["on", "paused"].includes(old.status) || old.when.repeat === "now") throw new Stop(409, "sent", "This one has already gone out. Copy it to send something new.");
  if (body.when.repeat === "now") throw new Stop(422, "invalid", "To send it now, copy it to a new notification.");
  await saveNotice(body, { by: req.admin.email, origin: originOf(req), old });
  await audit(req.admin, "notice.edit", { id: old.id, title: body.title, to: body.audience.kind, when: body.when.repeat }, req);
  wake();
  res.json({ id: old.id });
});
api.post("/notices/:id/:action", async (req, res) => {
  const n = await noticeOf(req.params.id);
  await changeNotice(n, req.params.action);
  await audit(req.admin, `notice.${req.params.action}`, { id: n.id, title: n.title }, req);
  if (req.params.action === "resume") wake();
  res.json({ ok: true });
});
api.post("/pictures", limit(60_000, 20), express.json({ limit: "4mb" }), async (req, res) => {
  const { image } = parse(z.object({ image: z.string().min(100, "Choose a picture.").max(4_000_000, "That picture is too large.") }), req.body);
  try { res.status(201).json(await savePicture(image)); } catch (e) { if (e.extra?.hostile) strike(ipOf(req), "file", { path: `console picture: ${e.extra.reason}` }); throw e; }
});

// --- activity ---

api.get("/activity", async (req, res) => {
  const q = {};
  if (typeof req.query.type === "string" && req.query.type) q.type = req.query.type.slice(0, 40);
  if (typeof req.query.user === "string" && req.query.user) q.userId = req.query.user.slice(0, 60);
  if (Number(req.query.before)) q.at = { $lt: Number(req.query.before) };
  const now = Date.now();
  const [rows, online, hour] = await Promise.all([
    collection("activity").find(q, { sort: { at: -1 }, limit: 60 }),
    collection("activity").find({ at: { $gt: now - 5 * 60_000 } }, { limit: 2000 }),
    collection("activity").count({ at: { $gt: now - 36e5 } }),
  ]);
  res.json({ entries: rows, now: new Set(online.map((a) => a.userId).filter(Boolean)).size, hour });
});
api.post("/results/clear", async (req, res) => {
  const n = await collection("results").deleteMany({});
  await audit(req.admin, "results.clear", { count: n }, req);
  res.json({ ok: true, count: n });
});

api.get("/safety", async (_req, res) => res.json({ events: await collection("events").find({}, { sort: { at: -1 }, limit: 100 }) }));
api.get("/audit", async (_req, res) => res.json({ entries: await collection("audit").find({}, { sort: { at: -1 }, limit: 150 }) }));

router.use("/admin/api", api);
router.get("/admin/filetype.js", (_req, res) => res.sendFile(path.join(ROOT, "engine/filetype.js"))); // the same check the server uses
router.use("/admin", express.static(path.join(ROOT, "admin"), { index: "index.html", maxAge: isProd ? "1h" : 0 }));
export default router;
