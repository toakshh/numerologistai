import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";

process.env.TEST_LIMITS = "1";
const { createApp } = await import("../app.js");
const { collection } = await import("../db.js");
const { _reset, flushAttacks, slots, unblock } = await import("../shield.js");
const { saveSettings } = await import("../settings.js");

const app = createApp();
const from = (ip) => ({ get: (p) => request(app).get(p).set("X-Forwarded-For", ip), post: (p) => request(app).post(p).set("X-Forwarded-For", ip) });
test.beforeEach(() => _reset());

test("a scanner is noticed and shut out, others are not", async () => {
  const bad = from("198.51.100.7");
  for (const p of ["/wp-login.php", "/.env", "/.git/config", "/phpmyadmin/", "/api/../../etc/passwd%2e%2e%2f"]) await bad.get(p).expect(404);
  const no = await bad.get("/api/status").set("Origin", "https://localhost").expect(403); assert.equal(no.headers["access-control-allow-origin"], "https://localhost"); // the app can read why
  await from("198.51.100.8").get("/api/status").expect(200);
  await flushAttacks();
  const rows = await collection("attacks").find({ ip: "198.51.100.7" });
  assert.ok(rows.some((r) => r.type === "scan" && r.n >= 5)); assert.ok(rows.length <= 4, "a burst is stored as a few rows");
  const b = await collection("blocks").findOne({ id: "198.51.100.7" }); assert.equal(b.auto, true); assert.ok(b.until - Date.now() <= 15 * 60_000);
  await unblock("198.51.100.7"); await bad.get("/api/status").expect(200);
});
test("a flood is limited, then blocked; repeat offenders wait longer", async () => {
  const bad = from("198.51.100.20"); const codes = [];
  for (let i = 0; i < 345; i++) codes.push((await bad.get("/api/status")).status);
  assert.equal(codes.filter((c) => c === 200).length, 300); assert.ok(codes.includes(429)); assert.equal(codes.at(-1), 403);
  const first = await collection("blocks").findOne({ id: "198.51.100.20" });
  _reset(); await collection("blocks").updateOne({ id: "198.51.100.20" }, { $set: { until: 0 } });
  for (let i = 0; i < 6; i++) await bad.get("/.env");
  const second = await collection("blocks").findOne({ id: "198.51.100.20" });
  assert.equal(second.times, 2); assert.ok(second.until - second.at > first.until - first.at);
});
test("someone signed in on a blocked shared address can still use the app", async () => {
  const net = from("198.51.100.40"); const { token } = (await net.post("/api/guest").send({ accepted: true }).expect(201)).body;
  for (let i = 0; i < 6; i++) await net.get("/.env");
  await net.get("/api/status").expect(403);
  await net.get("/api/me").set("Authorization", `Bearer ${token}`).expect(200);
  await net.get("/admin/").set("Authorization", `Bearer ${token}`).expect(403);
});
test("password guessing is limited by address", async () => {
  const bad = from("198.51.100.60"); const codes = [];
  for (let i = 0; i < 12; i++) codes.push((await bad.post("/api/auth/login").send({ email: `a${i}@example.test`, password: "guess" })).status);
  assert.deepEqual(codes.slice(0, 10), Array(10).fill(401)); assert.equal(codes[10], 429);
});
test("one IPv6 machine can't dodge limits by changing address", async () => {
  for (let i = 0; i < 6; i++) await from(`2001:db8:1:2::${i + 1}`).get("/.env");
  await from("2001:db8:1:2::ffff").get("/api/status").expect(403); await from("2001:db8:9:9::1").get("/api/status").expect(200);
});
test("raising the shield stops new profiles and tightens limits", async () => {
  await saveSettings({ shieldUp: true });
  await from("198.51.100.80").post("/api/guest").send({ accepted: true }).expect(403);
  const codes = []; for (let i = 0; i < 80; i++) codes.push((await from("198.51.100.81").get("/api/status")).status);
  assert.equal(codes.filter((c) => c === 200).length, 75);
  await saveSettings({ shieldUp: false });
});
test("oversized and broken requests are refused politely", async () => {
  const p = from("198.51.100.90").post("/api/guest").set("Content-Type", "application/json");
  await p.send("{broken").expect(400);
  await from("198.51.100.90").post("/api/guest").send({ x: "a".repeat(40_000) }).expect(400);
});
test("only so many replies are written at once", async () => {
  const s = slots(1); let free; const a = s.run(() => new Promise((r) => { free = r; }), () => "full");
  assert.equal(await s.run(async () => "ok", () => "full"), "full"); free("done"); assert.equal(await a, "done"); assert.equal(await s.run(async () => "ok", () => "full"), "ok");
});
