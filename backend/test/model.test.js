import test from "node:test";
import assert from "node:assert/strict";
import { config } from "../config.js";
import { listModels, setClient, thoughts } from "../brain/adapters.js";
import { extractNotes, moderate, streamReply } from "../brain/model.js";
import { aiUrl, connection, describe, modelRef, saveProvider, split } from "../brain/providers.js";
import { collection } from "../db.js";
import { buildChart } from "../engine/index.js";

const person = { fullName: "Meera Raghunathan", dob: "1994-10-16", tradition: "indian" };
const ctx = { person, chart: buildChart(person, "2026-12-29"), today: "2026-12-29" };
const input = [{ role: "developer", content: "CONTEXT" }, { role: "assistant", content: "Hello." }, { role: "user", content: "hi" }];
const args = JSON.stringify({ name: "Dev", dob: "1991-03-04", gender: "male" });
const run = async (over = {}) => { const out = []; for await (const p of streamReply({ model: "openai/gpt-5.5", instructions: "PERSONA", input, ctx, userKey: "k", ...over })) out.push(p); return { text: out.map((p) => p.delta ?? "").join(""), end: out.at(-1) }; };
const next = (turns, seen) => (r) => { seen.push(structuredClone(r)); const t = turns.shift(); if (t instanceof Error) throw t; return t; };
const err = (status, m = "no") => Object.assign(new Error(m), { status });

// Scripted stand-ins, in each provider's own wire shape.
const R = { text: (t) => [{ type: "response.output_text.delta", delta: t }, { type: "response.completed", response: { output: [], usage: { input_tokens: 10, output_tokens: 5 } } }], call: () => [{ type: "response.completed", response: { output: [{ type: "reasoning", id: "r" }, { type: "function_call", name: "check_person", call_id: "c1", arguments: args }], usage: { input_tokens: 10, output_tokens: 5 } } }] };
const openaiLike = (turns) => { const seen = []; setClient({ responses: { create: async (r) => next(turns, seen)(r) } }); return seen; };
const C = { text: (...t) => [...t.map((content) => ({ choices: [{ delta: { content } }] })), { choices: [], usage: { prompt_tokens: 10, completion_tokens: 5 } }], call: () => [{ choices: [{ delta: { reasoning_content: "hmm" } }] }, { choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "check_person", arguments: args.slice(0, 20) }, extra_content: { google: { thought_signature: "sig" } } }] } }] }, { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: args.slice(20) } }] } }] }, { choices: [], usage: { prompt_tokens: 10, completion_tokens: 5 } }] };
const chatLike = (turns) => { const seen = []; setClient({ chat: { completions: { create: async (r) => next(turns, seen)(r) } } }); return seen; };
const A = (events, final) => ({ async *[Symbol.asyncIterator]() { yield* events; }, finalMessage: async () => final });
const claude = (turns) => { const seen = []; setClient({ messages: { stream: next(turns, seen), create: async (r) => next(turns, seen)(r) } }); return seen; };
const say = (t) => A([{ type: "content_block_delta", delta: { type: "text_delta", text: t } }], { stop_reason: "end_turn", content: [{ type: "text", text: t }], usage: { input_tokens: 5, cache_read_input_tokens: 20, output_tokens: 5 } });

test.before(() => { config.aiStub = false; });
test.after(() => { config.aiStub = true; setClient(null); });

test("every API style runs the same calculation and gets the same answer back", async () => {
  let seen = openaiLike([R.call(), R.text("Dev is a 4.")]);
  let out = await run();
  assert.equal(out.text, "Dev is a 4."); assert.deepEqual(out.end.tools, ["check_person"]); assert.equal(out.end.usage.input, 20);
  assert.equal(JSON.parse(seen[1].input.at(-1).output).mulank, 4); assert.equal(seen[1].input.at(-3).type, "reasoning"); assert.equal(seen[0].store, false);

  seen = chatLike([C.call(), C.text("Dev is ", "a 4.")]);
  out = await run({ model: "deepseek/deepseek-chat" });
  assert.equal(out.text, "Dev is a 4."); assert.deepEqual(out.end.tools, ["check_person"]); assert.equal(out.end.model, "deepseek/deepseek-chat");
  const back = seen[1].messages; assert.equal(JSON.parse(back.at(-1).content).mulank, 4); assert.equal(back.at(-2).reasoning_content, "hmm"); assert.equal(back.at(-2).tool_calls[0].extra_content.google.thought_signature, "sig");
  assert.equal(seen[0].messages[0].role, "system"); assert.match(seen[0].messages[0].content, /PERSONA[\s\S]*CONTEXT/); assert.equal(seen[0].messages[1].role, "user");

  seen = claude([A([], { stop_reason: "tool_use", content: [{ type: "thinking", thinking: "", signature: "s" }, { type: "tool_use", id: "c1", name: "check_person", input: JSON.parse(args) }], usage: { input_tokens: 5, output_tokens: 5 } }), say("Dev is a 4.")]);
  out = await run({ model: "anthropic/claude-opus-5-6" });
  assert.equal(out.text, "Dev is a 4."); assert.equal(out.end.usage.cached, 20); assert.equal(out.end.usage.input, 30);
  assert.equal(seen[0].messages[0].role, "user"); assert.deepEqual(seen[0].system.map((s) => s.text), ["PERSONA", "CONTEXT"]); assert.equal(seen[0].output_config.effort, "low");
  const m = seen[1].messages; assert.equal(m.at(-2).content[0].type, "thinking"); assert.equal(m.at(-1).content[0].tool_use_id, "c1"); assert.equal(JSON.parse(m.at(-1).content[0].content).mulank, 4);
});
test("the backup answers when the first model can't, even at another provider", async () => {
  const seen = []; setClient({ responses: { create: async () => { throw err(401, "bad key"); } }, messages: { stream: next([say("Hello.")], seen) } });
  const out = await run({ backup: "anthropic/claude-sonnet-5-6" });
  assert.equal(out.text, "Hello."); assert.equal(out.end.model, "anthropic/claude-sonnet-5-6");
  setClient({ messages: { stream: () => A([], { stop_reason: "refusal", stop_details: { category: "bio" }, content: [], usage: {} }) }, responses: { create: async () => R.text("Hi.") } });
  assert.equal((await run({ model: "anthropic/claude-opus-5-6", backup: "openai/gpt-6.1-terra" })).text, "Hi.");
  openaiLike([err(401), err(500)]); await assert.rejects(run({ backup: "openai/gpt-6.1-terra" }));
});
test("a model without tool support still talks", async () => {
  const seen = chatLike([err(400, "this model does not support tools"), C.text("Hello."), C.text("Again.")]);
  assert.equal((await run({ model: "ollama/tiny" })).text, "Hello."); assert.ok(seen[0].tools); assert.equal(seen[1].tools, undefined);
  await run({ model: "ollama/tiny" }); assert.equal(seen[2].tools, undefined); // remembered
});
test("a model that loops on tools is stopped", async () => {
  const seen = openaiLike([R.call(), R.call(), R.call(), R.call(), R.text("Fine.")]);
  assert.equal((await run()).text, "Fine."); assert.equal(seen[4].tool_choice, "none");
});
test("reasoning written between think tags is never shown", async () => {
  chatLike([C.text("<thi", "nk>secret plan</th", "ink>\n\nHel", "lo <3")]);
  assert.equal((await run({ model: "nvidia/some/model-r1" })).text, "Hello <3");
  const t = thoughts(); assert.equal(t.push("a < b and c") + t.end(), "a < b and c");
});
test("notes are read as JSON from any provider, and bad JSON is refused", async () => {
  const good = { add: ["Has a dog called Biscuit"], update: [], remove: [], summary: "s", followUp: "", asks: ["a"] };
  chatLike([{ choices: [{ message: { content: `Sure!\n\`\`\`json\n${JSON.stringify(good)}\n\`\`\`` } }], usage: {} }]);
  assert.deepEqual((await extractNotes({}, "glm/glm-4.6", "k")).notes, good);
  const seen = claude([{ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(good) }], usage: {} }]);
  assert.deepEqual((await extractNotes({}, "anthropic/claude-haiku-5-5", "k")).notes, good); assert.equal(seen[0].output_config.format.type, "json_schema");
  chatLike([{ choices: [{ message: { content: '{"add":"nope"}' } }] }]); await assert.rejects(extractNotes({}, "glm/glm-4.6", "k"));
});
test("without an OpenAI key, screening uses the notes model", async () => {
  const had = process.env.OPENAI_API_KEY; delete process.env.OPENAI_API_KEY;
  chatLike([{ choices: [{ message: { content: '{"verdict":"crisis"}' } }] }]);
  assert.equal(await moderate("I can't go on", "deepseek/deepseek-chat"), "crisis");
  chatLike([err(500), err(500)]); assert.equal(await moderate("hello", "deepseek/deepseek-chat"), "ok");
  if (had) process.env.OPENAI_API_KEY = had;
});
test("keys are sealed, and only the last four characters come back", async () => {
  await saveProvider("deepseek", { key: "sk-test-abcdefgh1234" });
  assert.ok(!JSON.stringify(await collection("providers").find()).includes("abcdefgh")); assert.equal((await connection("deepseek")).key, "sk-test-abcdefgh1234");
  assert.deepEqual((await describe()).find((p) => p.id === "deepseek").key, { from: "saved", last4: "1234" });
});
test("model names and addresses are checked", () => {
  assert.deepEqual(split("openrouter/meta-llama/llama-4:free"), { provider: "openrouter", model: "meta-llama/llama-4:free" });
  for (const bad of ["gpt-5.5", "nobody/model", "openai/", "openai/a b"]) assert.equal(modelRef.safeParse(bad).success, false, bad);
  for (const bad of ["http://169.254.169.254/latest", "ftp://x.com", "https://user:pw@x.com", "nope", "http://example.com/v1"]) assert.equal(aiUrl.safeParse(bad).success, false, bad);
  for (const ok of ["https://api.example.com/v1", "http://localhost:11434/v1"]) assert.equal(aiUrl.safeParse(ok).success, true, ok);
});
test("the model list leaves out models that can't chat", async () => {
  setClient({ models: { list: () => (async function* () { for (const id of ["models/gemini-3-pro", "text-embedding-3-large", "gpt-image-2", "gpt-5.5"]) yield { id, created: 1 }; })() } });
  assert.deepEqual(await listModels({ id: "x", speaks: "chat", key: "k", url: "", version: 0 }), ["gemini-3-pro", "gpt-5.5"]);
});
