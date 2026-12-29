import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import request from "supertest";
import sharp from "sharp";
import { z } from "zod";
import { createApp } from "../app.js";
import { config } from "../config.js";
import { hashPassword, newTotpSecret, seal, sha256, totp } from "../crypto.js";
import { collection } from "../db.js";
import { dayReading } from "../engine/index.js";
import { instant, nextDate, noticeSchema, saveNotice, tidyNotices, uuidOf, wordsFor } from "../notices.js";
import { setPushLine } from "../push.js";
import { BATCH, sendDue } from "../sender.js";
import { closeUser, createGuest, mergeGuest, savePerson } from "../users.js";

const app = createApp();
const H = 36e5, D = 24 * H;
let clock = Date.parse("2027-01-04T00:00:00Z"); // a Monday
const at = (iso) => { clock = Date.parse(iso); };
const rests = [], go = () => sendDue({ now: () => clock, rest: async (ms) => { rests.push(ms); } });
let pushes = [], answer = () => ({ status: 200 });
setPushLine({ token: async () => "t", nap: async () => {}, post: async (_url, init) => { const m = JSON.parse(init.body).message, a = answer(m); if (a.status === 200) pushes.push(m); return { ok: a.status === 200, status: a.status, json: async () => a.body ?? {}, headers: new Headers() }; } });

async function member({ name = "Meera Raghunathan", dob = "1994-10-16", tz = "Asia/Kolkata", lang = "en", phone = true, ...more } = {}) {
  const u = await createGuest({ tz, lang });
  if (name) await savePerson(u.id, { fullName: name, dob, tradition: "indian", isSelf: true });
  const token = `phone-${u.id}`;
  if (phone) await collection("pushTokens").insertOne({ id: sha256(token), userId: u.id, platform: "android", sealed: seal(token, sha256(token)), at: clock });
  await collection("users").updateOne({ id: u.id }, { $set: { push: phone, createdAt: clock, lastSeenAt: clock, ...more } });
  return { ...u, token };
}
const plan = (o = {}) => saveNotice(noticeSchema.parse({ title: "Hello {name}", body: "{today}", translate: false, audience: { kind: "everyone" }, when: { repeat: "now" }, ...o }), { by: "a@b.c", origin: "https://api.example.test", now: clock });
const mine = (u) => collection("inbox").find({ userId: u.id });
const lastRun = async (n) => (await collection("noticeRuns").find({ noticeId: n.id }, { sort: { createdAt: -1 }, limit: 1 }))[0];
const daily = { repeat: "daily", time: "08:00", clock: "theirs", zone: "Asia/Kolkata" };

test.beforeEach(async () => { config.firebase = { project: "p", email: "e", key: "k" }; pushes = []; rests.length = 0; answer = () => ({ status: 200 }); for (const c of ["users", "people", "inbox", "notices", "noticeRuns", "pushTokens"]) await collection(c).deleteMany({}); });

test("clocks are right in every zone, including when they change", () => {
  assert.equal(new Date(instant("2027-01-04", "08:00", "Asia/Kolkata")).toISOString(), "2027-01-04T02:30:00.000Z");
  assert.equal(new Date(instant("2027-01-04", "08:00", "America/New_York")).toISOString(), "2027-01-04T13:00:00.000Z");
  assert.equal(new Date(instant("2027-07-04", "08:00", "America/New_York")).toISOString(), "2027-07-04T12:00:00.000Z");
});
test("made-up IDs are always valid ones", () => { for (let i = 0; i < 500; i++) assert.ok(z.uuid().safeParse(uuidOf(`x${i}`)).success); assert.equal(uuidOf("a"), uuidOf("a")); });
test("dates: weekly, monthly in short months, starts and ends", () => {
  assert.equal(nextDate({ repeat: "weekly", days: [1, 4] }, "2027-01-05"), "2027-01-07");
  assert.equal(nextDate({ repeat: "monthly", day: 31 }, "2027-02-01"), "2027-02-28");
  assert.equal(nextDate({ repeat: "monthly", day: 5 }, "2027-01-06"), "2027-02-05");
  assert.equal(nextDate({ repeat: "daily", date: "2027-03-01" }, "2027-01-06"), "2027-03-01");
  assert.equal(nextDate({ repeat: "daily", until: "2027-01-05" }, "2027-01-06"), null);
  assert.equal(nextDate({ repeat: "once", date: "2027-01-05" }, "2027-01-06"), null);
});

test("a general notification reaches everyone once, in their own words and language", async () => {
  at("2027-01-04T05:00:00Z");
  const a = await member(), b = await member({ name: "Kabir Anand", dob: "1991-04-12", lang: "hi" }), empty = await member({ name: null });
  const gone = await member(), paused = await member({ suspended: true });
  await closeUser(gone.id);
  const n = await plan(); await go(); await go();
  assert.equal(pushes.length, 3);
  const to = (u) => pushes.find((p) => p.token === u.token)?.notification;
  assert.deepEqual(to(a), { title: "Hello Meera", body: dayReading({ dob: "1994-10-16" }, "2027-01-04").line });
  assert.match(to(b).title, /Kabir/); assert.match(to(b).body, /[\u0900-\u097f]/); // the day's line, already in Hindi
  assert.equal(to(empty).title, "Hello"); assert.equal(to(gone), undefined); assert.equal(to(paused), undefined);
  assert.equal((await mine(a)).length, 1);
  const run = await lastRun(n);
  assert.deepEqual([run.status, run.people, run.phones, run.failed], ["done", 3, 3, 0]);
  assert.equal((await collection("notices").findOne({ id: n.id })).status, "done");
});

test("a daily note arrives at eight by each person's own clock", async () => {
  at("2027-01-04T10:00:00Z"); // 15:30 in India: today's eight o'clock has gone there, but not in New York
  const india = await member(), york = await member({ tz: "America/New_York" }), lost = await member({ tz: "Nowhere/Land" });
  const n = await plan({ when: daily });
  await go(); assert.equal(pushes.length, 0);
  at("2027-01-04T13:01:00Z"); await go();
  assert.deepEqual(pushes.map((p) => p.token), [york.token]);
  at("2027-01-05T02:31:00Z"); await go();
  assert.deepEqual(pushes.slice(1).map((p) => p.token).sort(), [india.token, lost.token].sort());
  at("2027-01-05T13:01:00Z"); await go(); at("2027-01-05T20:00:00Z"); await go();
  assert.equal((await mine(york)).length, 2); assert.equal((await mine(india)).length, 1);
  assert.equal((await collection("notices").findOne({ id: n.id })).status, "on");
});

test("if the server was off, a morning note isn't sent at night, but a one-time one still goes", async () => {
  at("2027-01-04T00:00:00Z");
  const u = await member();
  const d = await plan({ when: daily }), once = await plan({ title: "Once", when: { ...daily, repeat: "once", date: "2027-01-04" } });
  at("2027-01-04T15:00:00Z"); await go();
  assert.deepEqual(pushes.map((p) => p.notification.title), ["Once"]);
  const missed = (await collection("noticeRuns").find({ noticeId: d.id, on: "2027-01-04" }))[0];
  assert.deepEqual([missed.status, missed.missed, missed.people], ["done", 1, 0]);
  assert.equal((await lastRun(once)).people, 1); assert.equal((await mine(u)).length, 1);
});

test("people are handled in batches, with a rest after each, at the chosen pace", async () => {
  const many = BATCH * 2 + 30;
  for (let i = 0; i < many; i++) await collection("users").insertOne({ id: crypto.randomUUID(), guest: true, tz: "Asia/Kolkata", lang: "en", createdAt: clock, lastSeenAt: clock, suspended: false });
  const n = await plan(); await go();
  assert.equal((await lastRun(n)).people, many); assert.equal(await collection("inbox").count(), many);
  assert.equal(rests.length, 3); assert.ok(rests[0] > 3500 && rests[0] <= 4000); // 200 people at 3000 a minute is 4 seconds
});

test("a server that stops half way carries on without ringing anyone twice", async () => {
  const u = await member(), n = await plan();
  const real = collection("noticeRuns"); // stop just after the batch was sent, before it was written down
  await go(); assert.equal(pushes.length, 1);
  const run = await lastRun(n);
  await real.updateOne({ id: run.id }, { $set: { status: "open", nextAt: clock, "parts.0.cursor": "", "parts.0.done": false, leaseUntil: 0, worker: "" } });
  await collection("notices").updateOne({ id: n.id }, { $set: { status: "on" } });
  await go();
  assert.equal(pushes.length, 1); assert.equal((await mine(u)).length, 1); assert.equal((await lastRun(n)).status, "done");
});
test("a run held by another server is left alone until that server goes quiet", async () => {
  await member(); const n = await plan(), run = await lastRun(n);
  await collection("noticeRuns").updateOne({ id: run.id }, { $set: { leaseUntil: clock + 60_000, worker: "other" } });
  await go(); assert.equal(pushes.length, 0);
  clock += 61_000; await go(); assert.equal(pushes.length, 1);
});

test("phones that removed the app are forgotten, and a refused key doesn't stop the inbox", async () => {
  const a = await member(), b = await member();
  answer = (m) => (m.token === a.token ? { status: 404, body: { error: { details: [{ errorCode: "UNREGISTERED" }] } } } : { status: 200 });
  await plan(); await go();
  assert.equal(await collection("pushTokens").count({ userId: a.id }), 0); assert.equal((await collection("users").findOne({ id: a.id })).push, false);
  assert.equal(pushes.length, 1); assert.equal((await mine(a)).length, 1);
  answer = () => ({ status: 403, body: { error: { message: "denied" } } });
  const n = await plan(); await go(); const run = await lastRun(n);
  assert.equal(run.people, 2); assert.match(run.problem, /refused/); assert.equal((await mine(b)).length, 2);
});
test("a busy Google is tried again", async () => {
  await member(); let n = 0; answer = () => (++n < 3 ? { status: 503 } : { status: 200 });
  await plan(); await go(); assert.equal(pushes.length, 1);
});

test("groups and chosen people", async () => {
  const guest = await member({ lang: "ta" }), joined = await member({ guest: false, email: "m@example.test" }), quiet = await member({ createdAt: clock - 40 * D, lastSeenAt: clock - 20 * D });
  const who = async (audience) => { pushes = []; await plan({ audience }); await go(); return pushes.map((p) => p.token).sort(); };
  const group = (o) => ({ kind: "group", account: "any", activity: "any", langs: [], ...o });
  assert.deepEqual(await who(group({ account: "members" })), [joined.token]);
  assert.deepEqual(await who(group({ langs: ["ta"] })), [guest.token]);
  assert.deepEqual(await who(group({ activity: "quiet" })), [quiet.token]);
  assert.deepEqual(await who(group({ activity: "new", langs: ["en"] })), [joined.token]);
  assert.deepEqual(await who({ kind: "people", userIds: [quiet.id, guest.id] }), [quiet.token, guest.token].sort());
  assert.equal(noticeSchema.safeParse({ title: "a", body: "b", audience: group({}), when: { repeat: "now" } }).success, false);
  assert.equal(noticeSchema.safeParse({ title: "a", body: "Hi {email}", audience: { kind: "everyone" }, when: { repeat: "now" } }).success, false);
});

test("what a person sees when a blank can't be filled", () => {
  assert.deepEqual(wordsFor({ title: "Good morning, {name}", body: "{today} Talk to Anka, {name}." }, { lang: "en", person: null, on: "2027-01-04" }), { title: "Good morning", body: "Talk to Anka." });
});

test("accounts: phones and inbox follow a sign-in, and go when the account closes", async () => {
  const g = await member(), m = await member({ guest: false, email: "x@example.test", phone: false });
  await plan({ audience: { kind: "people", userIds: [g.id] } }); await go();
  await mergeGuest(await collection("users").findOne({ id: g.id }), m);
  assert.equal(await collection("pushTokens").count({ userId: m.id }), 1); assert.equal((await mine(m)).length, 1); assert.equal((await collection("users").findOne({ id: m.id })).push, true);
  await closeUser(m.id); assert.equal(await collection("pushTokens").count({ userId: m.id }), 0);
});

// --- through the API ---

const secret = newTotpSecret(), X = ["X-Requested-With", "nai-admin"];
let cookie;
const admin = (method, path) => request(app)[method](`/admin/api${path}`).set(...X).set("Cookie", cookie ?? "");
test("the console: only for admins", async () => {
  for (const [m, p] of [["get", "/notices"], ["post", "/notices"], ["post", "/pictures"], ["post", "/notices/reach"], ["put", `/notices/${crypto.randomUUID()}`]]) await admin(m, p).send(m === "get" ? undefined : {}).expect(401);
  await collection("admins").insertOne({ id: "n1", email: "n@example.test", passwordHash: await hashPassword("a long password"), totp: seal(secret, "n1") });
  const r = await request(app).post("/admin/api/login").set(...X).send({ email: "n@example.test", password: "a long password", code: totp(secret, Math.floor(Date.now() / 30000)) }).expect(200);
  cookie = r.headers["set-cookie"][0].split(";")[0];
});
test("the console: write, change, pause, stop, delete", async () => {
  clock = Date.now(); config.firebase = null;
  const u = await member({ guest: false, email: "pick@example.test" });
  const { body: found } = await admin("post", "/notices/find").send({ list: `PICK@example.test, nobody@example.test\n${crypto.randomUUID()}` }).expect(200);
  assert.deepEqual([found.people.map((p) => p.id), found.missing.length], [[u.id], 2]);
  assert.deepEqual((await admin("post", "/notices/reach").send({ audience: { kind: "everyone" } })).body, { people: 1, phones: 1 });
  const body = { title: "Good morning {name}", body: "{today}", translate: true, audience: { kind: "everyone" }, when: { repeat: "weekly", days: [1], time: "08:00", clock: "zone", zone: "Asia/Kolkata" } };
  const { body: made } = await admin("post", "/notices").send(body).expect(201);
  const see = async () => (await admin("get", `/notices/${made.id}`).expect(200)).body;
  assert.equal((await see()).notice.texts.hi.title, "Good morning {name} (hi)"); assert.equal((await see()).notice.origin, undefined);
  await admin("put", `/notices/${made.id}`).send({ ...body, title: "Hello" }).expect(200); assert.equal((await see()).notice.title, "Hello");
  await admin("post", `/notices/${made.id}/pause`).expect(200); assert.equal((await see()).notice.status, "paused");
  await admin("post", `/notices/${made.id}/resume`).expect(200); assert.equal((await see()).notice.status, "on");
  await admin("post", `/notices/${made.id}/stop`).expect(200); await admin("put", `/notices/${made.id}`).send(body).expect(409);
  await admin("post", `/notices/${made.id}/delete`).expect(200); await admin("get", `/notices/${made.id}`).expect(404);
  const bad = await admin("post", "/notices").send({ ...body, when: { ...body.when, days: [] } }).expect(422); assert.match(bad.body.error, /day of the week/);
  const past = await admin("post", "/notices").send({ ...body, when: { repeat: "once", date: "2020-01-01", time: "08:00", clock: "zone", zone: "UTC" } }).expect(422); assert.match(past.body.error, /passed/);
  assert.ok((await collection("audit").find()).filter((a) => a.action.startsWith("notice.")).length >= 6);
});
test("changing the words before anyone has been sent them changes what is sent", async () => {
  at("2027-01-04T00:00:00Z"); await member();
  const n = await plan({ title: "Old", when: daily }); await go(); // the day is open, but it isn't eight anywhere with people
  await saveNotice(noticeSchema.parse({ title: "New", body: "b", translate: false, audience: { kind: "everyone" }, when: daily }), { by: "x", origin: "", old: n, now: clock });
  at("2027-01-04T02:31:00Z"); await go();
  assert.deepEqual(pushes.map((p) => p.notification.title), ["New"]);
});

test("pictures are shrunk, cleaned, and go with the push", async () => {
  const big = await sharp({ create: { width: 2400, height: 1200, channels: 3, background: "#b01c5b" } }).withExif({ IFD0: { Copyright: "secret-owner" } }).jpeg().toBuffer();
  assert.ok(big.includes("secret-owner"));
  const { body: pic } = await admin("post", "/pictures").send({ image: big.toString("base64") }).expect(201);
  assert.equal(pic.width, 1000);
  const got = await request(app).get(`/media/${pic.id}.jpg`).expect(200).expect("Content-Type", /jpeg/).expect("Cache-Control", /immutable/);
  assert.ok(!got.body.includes("secret-owner"));
  await request(app).get(`/media/${crypto.randomUUID()}.jpg`).expect(404);
  await admin("post", "/pictures").send({ image: Buffer.from("<svg onload=alert(1)>".repeat(20)).toString("base64") }).expect(422);
  const u = await member(); await plan({ picture: pic.id }); await go();
  assert.equal(pushes[0].notification.image, `https://api.example.test/media/${pic.id}.jpg`); assert.equal(pushes[0].token, u.token);
  await collection("pictures").insertOne({ id: "loose", at: 1, data: "" }); await collection("pictures").updateOne({ id: pic.id }, { $set: { at: 1 } });
  await tidyNotices(); assert.equal(await collection("pictures").count({ id: "loose" }), 0); assert.equal(await collection("pictures").count({ id: pic.id }), 1);
});

test("the app: inbox, unread count, seen, and turning phones on and off", async () => {
  at(new Date().toISOString());
  const { body: g } = await request(app).post("/api/guest").send({ accepted: true, tz: "Asia/Kolkata" }).expect(201);
  const as = (r) => r.set("Authorization", `Bearer ${g.token}`);
  await as(request(app).post("/api/people")).send({ fullName: "Kabir Anand", dob: "1991-04-12", tradition: "indian", isSelf: true, tz: "Asia/Kolkata" }).expect(201);
  await request(app).get("/api/inbox").expect(401);
  await as(request(app).post("/api/me/push")).send({ token: "abc:def-ghi_jkl.mnopqrstu", platform: "android" }).expect(200);
  const n = await plan({ open: "numbers" }); await go(); assert.equal(pushes.length, 1); assert.equal(pushes[0].data.open, "numbers");
  assert.equal((await as(request(app).get("/api/me"))).body.unread, 1);
  const { items: [item] } = (await as(request(app).get("/api/inbox")).expect(200)).body;
  assert.equal(item.title, "Hello Kabir"); assert.equal(item.seen, false); assert.equal(item.id, pushes[0].data.inbox);
  await as(request(app).post("/api/inbox/seen")).send({ ids: [item.id] }).expect(200); await as(request(app).post("/api/inbox/seen")).send({}).expect(200);
  assert.equal((await lastRun(n)).seen, 1); assert.equal((await as(request(app).get("/api/me"))).body.unread, 0);
  await as(request(app).delete("/api/me/push")).send({ token: "abc:def-ghi_jkl.mnopqrstu" }).expect(200);
  assert.equal(await collection("pushTokens").count({ userId: g.user.id }), 0);
});
