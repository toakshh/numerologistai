// The safety check and the reply run side by side. These make sure speed never
// lets anything through that the check would have stopped.
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import request from "supertest";
import { createApp } from "../app.js";
import { setClient } from "../brain/adapters.js";
import { saveProvider } from "../brain/providers.js";
import { config } from "../config.js";
import { collection } from "../db.js";
import { saveSettings } from "../settings.js";

const app = createApp(), TZ = "Asia/Kolkata", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const had = process.env.OPENAI_API_KEY;
let verdict = "ok", checkTakes = 0, wordsRead = 0, sent = [];
const WORDS = "SECRETLY unchecked words that keep on coming one after another until the end of it all.".split(/(?<= )/);
const fake = { chat: { completions: { create: async (r) => {
  if (!r.stream) { await wait(checkTakes); const notes = JSON.stringify(r.messages).includes("followUp"); return { choices: [{ message: { content: JSON.stringify(notes ? { add: [], update: [], remove: [], summary: "", followUp: "", asks: [] } : { verdict }) } }] }; }
  sent.push(r); wordsRead = 0;
  return { async *[Symbol.asyncIterator]() { for (const w of WORDS) { wordsRead++; await wait(2); yield { choices: [{ delta: { content: w } }] }; } yield { choices: [], usage: { prompt_tokens: 10, completion_tokens: 5 } }; } };
} } } };

test.before(async () => {
  delete process.env.OPENAI_API_KEY; config.aiStub = false; setClient(fake);
  await saveProvider("deepseek", { key: "sk-test-abcdefgh1234" });
  await saveSettings({ chatModel: "deepseek/deepseek-chat", notesModel: "deepseek/deepseek-chat", backupModel: "deepseek/deepseek-chat", reuseResults: false });
});
test.after(() => { if (had) process.env.OPENAI_API_KEY = had; config.aiStub = true; setClient(null); });

async function guest() {
  const { body } = await request(app).post("/api/guest").send({ accepted: true, tz: TZ }).expect(201), auth = (r) => r.set("Authorization", `Bearer ${body.token}`);
  const p = (await auth(request(app).post("/api/people")).send({ fullName: "Meera Raghunathan", dob: "1994-10-16", tradition: "indian", isSelf: true, tz: TZ }).expect(201)).body.person;
  return { auth, say: async (text) => (await auth(request(app).post("/api/chat")).send({ personId: p.id, text, clientId: crypto.randomUUID(), tz: TZ })).text, thread: async () => (await auth(request(app).get(`/api/people/${p.id}/thread`))).body.messages };
}

test("a message that passes flows out in small pieces", async () => {
  verdict = "ok"; checkTakes = 0; const out = await (await guest()).say("How is my week?");
  assert.ok(out.split("event: delta").length > 8); assert.match(out, /event: done/);
});
test("nothing is shown before a slow check has passed", async () => {
  verdict = "ok"; checkTakes = 120; const g = await guest(), out = await g.say("How is my week?");
  assert.match(out, /SECRETLY/); assert.equal((await g.thread()).at(-1).text, WORDS.join("").trim());
});
test("a refused message shows none of the reply that was already being written, and stops it", async () => {
  verdict = "refuse"; checkTakes = 40; const g = await guest(), out = await g.say("Something it should not answer");
  assert.ok(!out.includes("SECRETLY") && !out.includes("event: delta")); assert.match(out, /not something I'll go into/); assert.ok(wordsRead < WORDS.length);
  assert.ok(!JSON.stringify(await g.thread()).includes("SECRETLY"));
});
test("someone in danger gets help instead, and isn't charged a message", async () => {
  verdict = "crisis"; checkTakes = 40; const g = await guest(), out = await g.say("words the simple check would miss");
  assert.ok(!out.includes("SECRETLY")); assert.match(out, /14416/); assert.match(out, /"chat":12/);
  assert.equal((await g.thread()).filter((m) => m.role === "user").length, 1);
});
test("what stays the same goes first, and what changes goes last", async () => {
  verdict = "ok"; checkTakes = 0; sent = []; const g = await guest(); await g.say("First thing"); await wait(60); await g.say("Second thing");
  const [a, b] = sent.map((r) => r.messages[0].content); let same = 0; while (a[same] === b[same] && same < a.length) same++;
  assert.ok(a.slice(0, same).includes("FORECAST") && !a.slice(0, same).includes("MEMORY\nYou last"));
  assert.ok((await collection("messages").count({})) > 0);
});
