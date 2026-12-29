import test from "node:test";
import assert from "node:assert/strict";
import { config } from "../config.js";
import { collection } from "../db.js";
import { setClient } from "../brain/adapters.js";
import { PROVIDERS, connection, describe, modelRef, resetProviders, saveProvider } from "../brain/providers.js";
import { explain } from "../brain/explain.js";
import { streamReply } from "../brain/model.js";
import { ROLES, STARTERS, checkKey, cloudProject, setStudio, fillGaps, newest, suggest, useProvider } from "../brain/starters.js";
import { getSettings, resetSettingsCache, saveSettings } from "../settings.js";

const BLOCKED = Object.assign(new Error("403 Requests to this API generativelanguage.googleapis.com method google.ai.generativelanguage.v1main.ModelService.ListModels are blocked."), { status: 403 });
/** A stand-in provider: what it lists, and what happens when it is asked something. */
const service = (list, reply = null) => setClient({ models: { list: () => (async function* () { if (list instanceof Error) throw list; for (const id of list) yield { id }; })() }, responses: { create: async () => (async function* () { yield { type: "response.completed", response: { output: [], usage: {} } }; })() }, chat: { completions: { create: async () => { if (reply) throw reply; return (async function* () { yield { choices: [{ delta: { content: "ok" } }] }; })(); } } } });
test.beforeEach(async () => { config.aiStub = false; delete process.env.OPENAI_API_KEY; for (const c of ["providers", "settings"]) await collection(c).deleteMany({}); resetProviders(); resetSettingsCache(); });
test.after(() => { config.aiStub = true; setClient(null); });

test("every suggestion is a name the console accepts, and the two pairs of eyes differ", () => {
  for (const [id, s] of Object.entries(STARTERS)) { assert.ok(PROVIDERS[id]); for (const m of Object.values(s)) if (m) assert.ok(modelRef.safeParse(`${id}/${m}`).success, m); assert.notEqual(s.palmModel, s.palmCheckModel); }
});
test("a newer version of the same model is suggested when the provider lists one", () => {
  assert.equal(newest("claude-opus-5-6", ["claude-opus-5-6", "claude-opus-6", "claude-opus-5-20250101", "claude-sonnet-7"]), "claude-opus-6");
  assert.equal(newest("gpt-5.5", ["gpt-5.5-2026-04-23", "gpt-5.5", "gpt-6.1-terra", "gpt-5.10"]), "gpt-5.10");
  assert.equal(newest("nvidia/nemotron-3-ultra-550b-a55b", ["nvidia/nemotron-3-ultra-550b-a55b", "nvidia/nemotron-3.5-lightning-30b-a3b"]), "nvidia/nemotron-3-ultra-550b-a55b");
  assert.equal(newest("gemini-3.8-flash", ["gemini-3.8-flash-lite", "gemini-4-carbon"]), null);
  assert.equal(suggest("deepseek", null).chatModel, "deepseek-v4-pro"); assert.equal(suggest("deepseek").palmCheckModel, undefined); assert.deepEqual(suggest("custom"), {});
});
test("Google's real refusal is put in words that say what to do", () => {
  assert.match(explain(BLOCKED, { id: "gemini" }), /isn't allowed to use the Gemini API.*aistudio/); assert.match(explain({ status: 402 }), /no credit/); assert.match(explain({ status: 401 }), /refused/); assert.match(explain({ status: 400, message: "400 Invalid Auth key." }), /all of it was copied/);
});
test("a key is really tried, even where anyone can list the models", async () => {
  await saveProvider("nvidia", { key: "nvapi-wrong-key-1234" });
  service(Object.values(STARTERS.nvidia), Object.assign(new Error("Unauthorized"), { status: 401 }));
  assert.equal((await checkKey("nvidia")).ok, false);
  const row = (await describe()).find((p) => p.id === "nvidia"); assert.equal(row.check.ok, false); assert.match(row.check.says, /refused/);
  service(Object.values(STARTERS.nvidia)); assert.equal((await checkKey("nvidia")).ok, true);
  await saveProvider("nvidia", { key: "nvapi-another-key-9999" }); assert.equal((await describe()).find((p) => p.id === "nvidia").check, null); // a new key hasn't been tried
  service(BLOCKED, BLOCKED); await saveProvider("gemini", { key: "AQ.blocked-key-0000" }); assert.match((await checkKey("gemini")).says, /Gemini API/);
});
test("with no other key, a working one takes over every job by itself", async () => {
  await saveProvider("gemini", { key: "good-key-123456" }); service([...new Set(Object.values(STARTERS.gemini))]);
  const filled = await fillGaps("gemini"); assert.deepEqual(Object.keys(filled).sort(), [...ROLES].sort());
  const s = await getSettings(); assert.equal(s.chatModel, "gemini/gemini-4-carbon"); assert.equal(s.notesModel, "gemini/gemini-3.5-flash-lite");
});
test("what already works is left alone, and changes only when asked", async () => {
  process.env.OPENAI_API_KEY = "sk-present-0000"; await saveProvider("gemini", { key: "good-key-123456" }); service([]);
  assert.deepEqual(await fillGaps("gemini"), {}); const before = await getSettings();
  await useProvider("gemini", "all"); const s = await getSettings();
  assert.equal(s.chatModel, "gemini/gemini-4-carbon"); assert.equal(s.backupModel, before.backupModel); // OpenAI stays as the stand-in
  await saveSettings({ chatModel: "openai/gpt-5.5" }); await useProvider("gemini", "backup"); const b = await getSettings();
  assert.equal(b.backupModel, "gemini/gemini-3.8-flash"); assert.equal(b.chatModel, "openai/gpt-5.5");
  delete process.env.OPENAI_API_KEY;
});
test("a stand-in whose key fails is replaced too", async () => {
  process.env.OPENAI_API_KEY = "sk-present-0000"; await saveProvider("gemini", { key: "AQ.blocked-key-0000" }); service([], BLOCKED);
  await saveSettings({ chatModel: "gemini/gemini-4-carbon", backupModel: "gemini/gemini-3.8-flash" }); await useProvider("openai", "all");
  const s = await getSettings(); assert.ok(ROLES.every((r) => s[r].startsWith("openai/")), JSON.stringify(s)); delete process.env.OPENAI_API_KEY;
});
test("a key refused in the middle of a chat is flagged for the console", async () => {
  await saveProvider("gemini", { key: "AQ.blocked-key-0000" }); service([], BLOCKED);
  await assert.rejects(async () => { for await (const _ of streamReply({ model: "gemini/gemini-4-carbon", backup: "gemini/gemini-3.8-flash", instructions: "x", input: [{ role: "user", content: "hi" }], userKey: "u" })); });
  await new Promise((r) => setTimeout(r, 20)); assert.match((await describe()).find((p) => p.id === "gemini").check.says, /Gemini API/);
});
test("a Google Cloud key is recognised and sent to Google Cloud", async () => {
  const answer = { error: { code: 403, details: [{ reason: "API_KEY_SERVICE_BLOCKED", metadata: { consumer: "projects/123456789", service: "generativelanguage.googleapis.com" } }] } };
  assert.equal(cloudProject(answer), "123456789"); assert.equal(cloudProject({ error: { details: [{ reason: "API_KEY_SERVICE_BLOCKED", metadata: { consumer: "projects/1/../../evil" } }] } }), null); assert.equal(cloudProject(null), null);
  await saveProvider("gemini", { key: "AQ.cloud-key-7777" }); setStudio(async () => answer); let asked;
  setClient({ chat: { completions: { create: async (r) => { asked = r.model; return (async function* () { yield { choices: [{ delta: { content: "ok" } }] }; })(); } } } });
  assert.equal((await checkKey("gemini")).ok, true); assert.equal(asked, "google/gemini-3.5-flash-lite");
  const c = await connection("gemini"); assert.match(c.url, /^https:\/\/aiplatform\.googleapis\.com\/v1\/projects\/123456789\//); assert.equal(c.keyHeader, "x-goog-api-key");
  setStudio(async () => null); await saveProvider("gemini", { key: "AIza-studio-key-1" }); assert.match((await connection("gemini")).url, /generativelanguage/); // a new key starts afresh
});
test("a key never follows a changed address", async () => {
  await saveProvider("custom", { key: "sk-custom-secret-1", url: "https://good.example/v1" }); assert.equal((await connection("custom")).key, "sk-custom-secret-1");
  await saveProvider("custom", { url: "https://evil.example/v1" }); assert.equal((await connection("custom")).key, "");
  process.env.CUSTOM_AI_API_KEY = "from-the-server"; assert.equal((await connection("custom")).key, ""); assert.equal((await describe()).find((p) => p.id === "custom").key, null); delete process.env.CUSTOM_AI_API_KEY;
  await saveProvider("custom", { key: "sk-custom-secret-2", url: "https://new.example/v1" }); await saveProvider("custom", { url: "https://new.example/v1" }); assert.equal((await connection("custom")).key, "sk-custom-secret-2");
});
