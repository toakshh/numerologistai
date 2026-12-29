import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import request from "supertest";
import { createApp } from "../app.js";
import { hashPassword, newTotpSecret, seal, totp } from "../crypto.js";
import { collection } from "../db.js";
import { outbox } from "../mail.js";

const app = createApp();
const secret = newTotpSecret(), password = crypto.randomUUID();
let cookie;
const admin = (m, p) => request(app)[m](`/admin/api${p}`).set("X-Requested-With", "nai-admin").set("Cookie", cookie);
const phone = (id, info = "android, Pixel 9") => (r) => r.set("X-Device", id).set("X-Device-Info", info);
async function guest(on) {
  const { body } = await on(request(app).post("/api/guest")).send({ accepted: true });
  const auth = (r) => on(r.set("Authorization", `Bearer ${body.token}`));
  return { ...body, auth };
}
const me = { fullName: "Meera Raghunathan", dob: "1994-10-16", tradition: "indian", isSelf: true };

test.before(async () => {
  await collection("admins").insertOne({ id: "a", email: "o@example.test", passwordHash: await hashPassword(password), totp: seal(secret, "a") });
  const r = await request(app).post("/admin/api/login").set("X-Requested-With", "nai-admin").send({ email: "o@example.test", password, code: totp(secret, Math.floor(Date.now() / 30000)) }).expect(200);
  cookie = r.headers["set-cookie"][0].split(";")[0];
});

test("reinstalling on the same phone links the accounts and doesn't refill the day", async () => {
  const on = phone("a1b2c3d4e5f60718");
  const a = await guest(on); const { person } = (await a.auth(request(app).post("/api/people")).send(me).expect(201)).body;
  await a.auth(request(app).post("/api/chat")).send({ personId: person.id, text: "hello there", clientId: crypto.randomUUID() }).expect(200);
  const b = await guest(on); assert.notEqual(a.user.id, b.user.id); assert.equal(b.left.chat, 11);
  assert.equal((await guest(phone("ffffeeeeddddcccc"))).left.chat, 12);
  const d = (await admin("get", `/users/${b.user.id}`).expect(200)).body.links.find((l) => l.kind === "device");
  assert.equal(d.others[0].id, a.user.id); assert.equal(d.label, "android, Pixel 9"); assert.equal(d.value.length, 32);
  assert.ok(!JSON.stringify(await collection("links").find()).includes("a1b2c3d4e5f60718"), "the raw identifier is never stored");
  const row = (await admin("get", "/users?list=guests")).body.users.find((u) => u.id === b.user.id); assert.equal(row.device.others, 1);
  assert.equal((await admin("get", "/security")).body.devices[0].accounts.length, 2);
});
test("a blocked phone can't start over", async () => {
  const on = phone("1111222233334444"); const g = await guest(on);
  const { value } = (await admin("get", `/users/${g.user.id}`)).body.links.find((l) => l.kind === "device");
  await admin("post", "/security/block").send({ ip: `device:${value}`, hours: 24 }).expect(200);
  await on(request(app).post("/api/guest")).send({ accepted: true }).expect(403);
  await admin("post", "/security/unblock").send({ ip: `device:${value}` }).expect(200); await on(request(app).post("/api/guest")).send({ accepted: true }).expect(201);
});
test("closed accounts are hidden unless asked for, and can be reopened", async () => {
  const email = `c${Date.now()}@example.test`, g = await guest(phone("9999888877776666"));
  await g.auth(request(app).post("/api/auth/email/start")).send({ email, password }).expect(200);
  const reg = await g.auth(request(app).post("/api/auth/email/confirm")).send({ email, code: outbox.at(-1).code }).expect(201);
  await request(app).post("/api/me/close").set("Authorization", `Bearer ${reg.body.token}`).send({ password }).expect(200);
  const ids = async (list) => (await admin("get", `/users?list=${list}`)).body.users.map((u) => u.id);
  for (const l of ["all", "members", "guests", "paused", "nonsense"]) assert.ok(!(await ids(l)).includes(g.user.id), l);
  assert.deepEqual(await ids("deleted"), [g.user.id]);
  const row = (await admin("get", `/users?list=deleted&q=${email}`)).body.users[0]; assert.equal(row.email, email); assert.ok(row.deletedAt);
  await admin("post", `/users/${g.user.id}/delete`).expect(404); // nothing in the API erases anyone
  await admin("post", `/users/${g.user.id}/reopen`).expect(200);
  await request(app).post("/api/auth/login").send({ email, password }).expect(200); assert.deepEqual(await ids("deleted"), []);
});
test("AI settings: keys go in and never come out, models are validated", async () => {
  await admin("put", "/ai/providers/glm").send({ key: "zai-secret-key-9876" }).expect(200);
  const ai = (await admin("get", "/ai").expect(200)); assert.ok(!ai.text.includes("zai-secret")); assert.equal(ai.body.providers.find((p) => p.id === "glm").key.last4, "9876");
  assert.ok(!JSON.stringify(await collection("audit").find()).includes("zai-secret"));
  await admin("put", "/ai/providers/openai").send({ url: "https://evil.example/v1" }).expect(422); await admin("put", "/ai/providers/custom").send({ url: "http://169.254.169.254/" }).expect(422);
  const keyless = await admin("patch", "/settings").send({ chatModel: "anthropic/claude-opus-5-6" }).expect(422); assert.match(keyless.body.error, /Add a key first/);
  await admin("put", "/ai/providers/anthropic").send({ key: "sk-ant-pretend-key" }).expect(200); await admin("patch", "/settings").send({ chatModel: "anthropic/claude-opus-5-6" }).expect(200); await admin("patch", "/settings").send({ chatModel: "gpt-5.5" }).expect(422);
  await admin("post", "/ai/providers/glm/forget").expect(200); assert.equal((await admin("get", "/ai")).body.providers.find((p) => p.id === "glm").key?.from ?? null, process.env.ZAI_API_KEY ? "environment" : null);
  await admin("get", "/ai/providers/custom/models").expect(422);
});

test("the console shows cleared chats as deleted, and records who looked", async () => {
  const g = await guest(phone("7777666655554444")); const { person } = (await g.auth(request(app).post("/api/people")).send(me)).body;
  const say = (text) => g.auth(request(app).post("/api/chat")).send({ personId: person.id, text, clientId: crypto.randomUUID() }).expect(200);
  await say("the first chat"); await g.auth(request(app).delete(`/api/people/${person.id}/thread`)); await say("the second chat");
  const [c] = (await admin("get", `/users/${g.user.id}/conversations`).expect(200)).body.conversations; assert.equal(c.messages, 6); assert.equal(c.deleted, 3); assert.equal(c.name, "Meera Raghunathan");
  const { messages } = (await admin("get", `/users/${g.user.id}/conversations/${person.id}`).expect(200)).body;
  assert.equal(messages.find((m) => m.text === "the first chat").deletedAt > 0, true); assert.equal(messages.find((m) => m.text === "the second chat").deletedAt, null);
  assert.ok((await admin("get", "/audit")).body.entries.some((e) => e.action === "conversation.open"));
});
test("feedback arrives with the question, the reply, the reason and the model", async () => {
  const g = await guest(phone("5555444433332222")); const { person } = (await g.auth(request(app).post("/api/people")).send({ ...me, fullName: "Ravi Menon" })).body;
  const res = await g.auth(request(app).post("/api/chat")).send({ personId: person.id, text: "What suits me?", clientId: crypto.randomUUID() });
  const { id } = JSON.parse(res.text.split("event: done\ndata: ")[1].split("\n")[0]);
  await g.auth(request(app).post("/api/feedback")).send({ messageId: id, value: -1, reasons: ["wrong-number", "vague"], note: "My number is 5" }).expect(201);
  await g.auth(request(app).post("/api/feedback")).send({ value: 1, note: "Lovely app" }).expect(201);
  const all = (await admin("get", "/feedback").expect(200)).body; const f = all.feedback.find((x) => x.kind === "reply");
  assert.equal(f.question, "What suits me?"); assert.equal(f.note, "My number is 5"); assert.ok(f.text.length > 20); assert.equal(f.model, "stub"); assert.equal(all.reasons.vague.wrong, 1); assert.equal(all.totals.liked, 1);
  assert.ok((await admin("get", "/feedback?value=liked")).body.feedback.every((x) => x.value === 1));
  await admin("post", `/feedback/${f.id}/done`).expect(200); assert.ok(!(await admin("get", "/feedback?status=new")).body.feedback.some((x) => x.id === f.id));
});
