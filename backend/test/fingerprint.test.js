import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import request from "supertest";
import { createApp } from "../app.js";
import { collection } from "../db.js";
import { fingerprint } from "../fingerprint.js";
import { saveSettings, utcDay } from "../settings.js";

const app = createApp();
const dev = { fullName: "Dev Malhotra", callName: "Dev", dob: "1991-03-04", tradition: "indian", isSelf: true };
const settle = () => new Promise((r) => setTimeout(r, 60));
async function guest(over = {}) {
  const { token, user } = (await request(app).post("/api/guest").send({ accepted: true })).body;
  const auth = (r) => r.set("Authorization", `Bearer ${token}`);
  const { person } = (await auth(request(app).post("/api/people")).send({ ...dev, ...over }).expect(201)).body;
  return { auth, user, person };
}
const last = (res) => JSON.parse(res.text.split("\n\n").filter((b) => b.startsWith("event: done"))[0].split("data: ")[1]);
const read = async (g, extra = {}) => last(await g.auth(request(app).post("/api/readings")).send({ personId: g.person.id, topicId: "career", ...extra }).expect(200));
const ask = async (g, text) => last(await g.auth(request(app).post("/api/chat")).send({ personId: g.person.id, text, clientId: crypto.randomUUID() }).expect(200));
const reused = async () => (await collection("metrics").findOne({ id: utcDay() }))?.reused ?? 0;

test("the same data written differently has the same fingerprint, any real difference changes it", () => {
  const base = { a: "Dev  Malhotra ", b: { x: 1, y: undefined }, q: "When is my golden period?" };
  assert.equal(fingerprint(base), fingerprint({ q: "when is my golden period", b: { x: 1 }, a: "dev malhotra" }));
  assert.notEqual(fingerprint(base), fingerprint({ ...base, a: "Dev Malhotr" })); assert.equal(fingerprint(base).length, 64);
});
test("a second person with identical data gets the saved reading, free of charge", async () => {
  const a = await guest(), b = await guest({ fullName: "dev  malhotra" });
  const first = await read(a), before = await reused(), second = await read(b);
  assert.equal(second.text, first.text); assert.equal(await reused(), before + 1); assert.equal(first.reading, 0); assert.equal(second.reading, 1);
});
test("any detail that shaped a reading keeps it apart", async () => {
  await read(await guest()); const before = await reused();
  for (const o of [{ work: "teacher" }, { note: "Waiting for a visa" }, { dob: "1991-03-05" }, { tradition: "western" }, { callName: "Devu" }]) await read(await guest(o));
  assert.equal(await reused(), before);
});
test("once Anka knows something private, results are never shared", async () => {
  const a = await guest({ fullName: "Ira Sen", callName: "Ira" }); await ask(a, "My brother Kabir owes me money"); await settle();
  const before = await reused(); await read(a); await read(await guest({ fullName: "Ira Sen", callName: "Ira" }));
  assert.equal(await reused(), before);
});
test("the same opening question is answered from memory, later ones are not", async () => {
  const mk = () => guest({ fullName: "Tara Bose", callName: "Tara" });
  const a = await mk(), b = await mk(); const x = await ask(a, "When does the golden period start?"), before = await reused(), y = await ask(b, "when does the golden period start");
  assert.equal(x.text, y.text); assert.equal(await reused(), before + 1); assert.equal(y.chat, 12);
  await ask(b, "And after that?"); assert.equal(await reused(), before + 1);
});
test("a disliked answer, a rewrite, and a closed account are all respected", async () => {
  const mk = () => guest({ fullName: "Neel Rao", callName: "Neel" });
  const a = await mk(); const x = await ask(a, "What suits the way I work?"); const before = await reused();
  await a.auth(request(app).post("/api/feedback")).send({ messageId: x.id, value: -1 }); await ask(await mk(), "What suits the way I work?"); assert.equal(await reused(), before);
  const c = await mk(); await read(c); await saveSettings({ guestReading: 5 }); await read(c, { fresh: true }); assert.equal(await reused(), before); await saveSettings({ guestReading: 1 });
  await c.auth(request(app).post("/api/me/close")).send({}).expect(200);
  assert.equal(await collection("results").count({ userId: c.user.id }), 0);
});
test("saved results are sealed and can be switched off", async () => {
  await read(await guest({ fullName: "Uma Nair", callName: "Uma" }));
  assert.ok(!JSON.stringify(await collection("results").find()).includes("Mulank"));
  await saveSettings({ reuseResults: false }); const before = await reused(); await read(await guest({ fullName: "Uma Nair", callName: "Uma" })); assert.equal(await reused(), before); await saveSettings({ reuseResults: true });
});
