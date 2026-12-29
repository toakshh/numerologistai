import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import request from "supertest";
import { createApp } from "../app.js";
import { hashPassword, newTotpSecret, open, seal, totp, verifyPassword, verifyTotp } from "../crypto.js";
import { collection } from "../db.js";
import { _reset, strike } from "../shield.js";

const app = createApp();
const secret = newTotpSecret(), password = crypto.randomUUID(), email = "owner@example.test";
const step = () => Math.floor(Date.now() / 30000);
const X = ["X-Requested-With", "nai-admin"];
let cookie;
const api = (method, path) => request(app)[method](`/admin/api${path}`).set(...X).set("Cookie", cookie ?? "");
const login = (o = {}) => request(app).post("/admin/api/login").set(...X).send({ email, password, code: totp(secret, step()), ...o });

test.before(async () => { await collection("admins").insertOne({ id: "a1", email, passwordHash: await hashPassword(password), totp: seal(secret, "a1") }); });

test("one-time codes follow RFC 6238 and work once", () => {
  assert.equal(totp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", Math.floor(59 / 30)), "287082"); // published vector
  const now = Date.now(), s = Math.floor(now / 30000), code = totp(secret, s);
  assert.equal(verifyTotp(secret, code, 0, now), s); assert.equal(verifyTotp(secret, code, s, now), null); assert.equal(verifyTotp(secret, "000", 0, now), null);
});
test("sealed records are bound to their owner", async () => {
  const s = seal({ a: 1 }, "x"); assert.deepEqual(open(s, "x"), { a: 1 }); assert.throws(() => open(s, "y"));
  assert.equal(await verifyPassword("anything", undefined), false);
});
test("nothing works without signing in", async () => {
  for (const p of ["/overview", "/users", "/topics", "/settings", "/reports", "/audit", "/safety"]) await api("get", p).expect(401);
  await request(app).post("/admin/api/login").send({ email }).expect(403); // missing header
  await login({ password: "wrong" }).expect(401); await login({ code: "000000" }).expect(401);
});
test("signing in, and the cookie is locked down", async () => {
  const r = await login().expect(200); cookie = r.headers["set-cookie"][0];
  assert.match(cookie, /HttpOnly/); assert.match(cookie, /SameSite=Strict/); cookie = cookie.split(";")[0];
  await login().expect(401); // the same code can't be used again
  assert.equal((await api("get", "/me").expect(200)).body.email, email);
});
test("settings and readings change the app at once", async () => {
  await api("patch", "/settings").send({ notice: "Back at 6 pm", chatEnabled: false }).expect(200);
  await api("patch", "/settings").send({ guestChat: -4 }).expect(422); await api("patch", "/settings").send({ surprise: 1 }).expect(422);
  const t = (await api("get", "/topics")).body.topics.find((x) => x.id === "money");
  await api("put", "/topics/money").send({ ...t, enabled: false }).expect(200);
  const s = (await request(app).get("/api/status")).body;
  assert.equal(s.open, false); assert.equal(s.notice, "Back at 6 pm"); assert.ok(!s.topics.some((x) => x.id === "money")); assert.ok(!JSON.stringify(s.topics).includes("guidance"));
  await api("patch", "/settings").send({ chatEnabled: true }).expect(200);
});
test("suspending someone signs them out, and it is on the record", async () => {
  const g = (await request(app).post("/api/guest").send({ accepted: true })).body;
  await api("post", `/users/${g.user.id}/suspend`).expect(200);
  await request(app).get("/api/me").set("Authorization", `Bearer ${g.token}`).expect(401);
  const detail = (await api("get", `/users/${g.user.id}`).expect(200)).body; assert.equal(detail.user.suspended, true);
  const log = (await api("get", "/audit")).body.entries.map((e) => e.action);
  for (const a of ["login", "login.failed", "settings.save", "topic.save", "user.suspend"]) assert.ok(log.includes(a), a);
  assert.equal((await api("get", "/overview").expect(200)).body.days.length, 30);
});
test("security and activity show attempts, blocks and people, never words", async () => {
  strike("203.0.113.9", "scan", { path: "/wp-login.php" }); strike("203.0.113.9", "scan", { path: "/wp-login.php" });
  await api("post", "/security/block").send({ ip: "203.0.113.9", hours: 24 }).expect(200);
  await api("post", "/security/block").send({ ip: "drop table", hours: 1 }).expect(422);
  const s = (await api("get", "/security").expect(200)).body;
  const src = s.sources.find((x) => x.ip === "203.0.113.9");
  assert.equal(src.types.scan, 2); assert.equal(s.blocks[0].ip, "203.0.113.9"); assert.equal(s.days.length, 14); assert.ok(s.sessions.some((x) => x.current));
  await api("post", "/security/unblock").send({ ip: "203.0.113.9" }).expect(200);
  assert.equal((await api("get", "/security")).body.blocks.length, 0);
  const a = (await api("get", "/activity").expect(200)).body;
  assert.ok(a.entries.some((e) => e.type === "joined")); assert.ok((await api("get", "/activity?type=joined")).body.entries.every((e) => e.type === "joined"));
});
test("palm photos can be opened from someone's page, and every opening is on the record", async () => {
  const { drawHand, toJpeg } = await import("./hands.mjs"), g = (await request(app).post("/api/guest").send({ accepted: true }).expect(201)).body, auth = (r) => r.set("Authorization", `Bearer ${g.token}`);
  const person = (await auth(request(app).post("/api/people")).send({ fullName: "Kabir Anand", dob: "1990-03-09", tradition: "indian", isSelf: true }).expect(201)).body.person;
  const [left, right] = await Promise.all([1, 2].map(async (seed) => (await toJpeg(drawHand({ w: 500, h: 660, seed, turn: seed * 6 }))).toString("base64")));
  await auth(request(app).post(`/api/people/${person.id}/palm`)).set("X-Device-Info", "android, ONEPLUS A6010").send({ left, right, writes: "right", agreed: true, details: { left: { lat: 18.52, lon: 73.85 }, right: {} } }).expect(200);
  assert.equal((await api("get", `/users/${g.user.id}`)).body.counts.palms, 1);
  const opened = async () => (await api("get", "/audit")).body.entries.filter((e) => e.action === "palm.open").length, before = await opened();
  const { palm } = (await api("get", `/users/${g.user.id}/palm`).expect(200)).body; assert.equal(palm.device, "android, ONEPLUS A6010"); assert.equal(palm.photos.left.details.lat, 18.52); assert.notEqual(palm.photos.left.image, left); assert.equal(await opened(), before + 1);
  await auth(request(app).delete(`/api/people/${person.id}/palm`)).expect(200); assert.equal((await api("get", `/users/${g.user.id}/palm`)).body.palm, null);
  await request(app).get(`/admin/api/users/${g.user.id}/palm`).expect(401);
});
test("five wrong tries lock the console, even for the right password", async () => {
  _reset();
  await collection("admins").updateOne({ id: "a1" }, { $set: { fails: 0, lastStep: 0 } });
  for (let i = 0; i < 5; i++) await login({ password: "wrong" }).expect(401);
  await login().expect(429);
});
test("signing out ends the session", async () => { await api("post", "/logout").expect(200); await api("get", "/me").expect(401); });
