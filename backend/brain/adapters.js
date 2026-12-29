// One small adapter per API style. Each offers the same five things:
//   begin(request)            the conversation in that API's own shape
//   turn(state, request)      async generator: yields { delta }, returns { calls, usage }
//   answer(state, results)    adds calculation results before the next turn
//   json(request)             one reply that must be JSON
//   look(request)             the same, about pictures (base64 JPEG)
// The tool loop, fallback and safety checks live in model.js and know nothing
// about any provider.

import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { toolSpecs } from "./tools.js";

const clients = new Map();
export function clientFor(c) {
  const k = `${c.id}:${c.version}:${c.url}:${c.key.slice(-6)}`;
  if (!clients.has(k)) {
    if (clients.size > 20) clients.clear();
    const common = { apiKey: c.key || "none", timeout: 90_000, maxRetries: 2 };
    clients.set(k, c.speaks === "anthropic" ? new Anthropic({ ...common, ...(c.url ? { baseURL: c.url } : {}) }) : new OpenAI({ ...common, ...(c.url ? { baseURL: c.url } : {}), ...(c.keyHeader ? { defaultHeaders: { [c.keyHeader]: c.key, Authorization: null } } : {}) }));
  }
  return clients.get(k);
}
/** Tests only: use this client for every provider. */
let fake = null;
export const setClient = (c) => { fake = c; };
const use = (c) => fake ?? clientFor(c);

const system = (input) => input.filter((m) => m.role === "developer").map((m) => m.content);
/** Many models insist on starting with the user and on strict turns. */
function turns(input) {
  const out = [];
  for (const { role, content } of input) {
    if (role === "developer") continue;
    if (!out.length && role === "assistant") out.push({ role: "user", content: "(opens the conversation)" });
    if (out.at(-1)?.role === role) out.at(-1).content += `\n\n${content}`; else out.push({ role, content });
  }
  return out;
}
const refused = (what) => Object.assign(new Error(`The model declined (${what})`), { status: 503 });

// --- OpenAI Responses ---

const thinks = (model) => /^(gpt-[5-9]|o\d)/.test(model);
const responses = {
  begin: (r) => ({ items: [...r.input] }),
  async *turn(s, r) {
    const stream = await use(r.connection).responses.create({
      model: r.model, instructions: r.instructions, input: s.items, stream: true, store: false, max_output_tokens: r.maxTokens,
      safety_identifier: r.userKey, prompt_cache_key: "anka-v2",
      ...(r.tools ? { tools: toolSpecs, tool_choice: r.last ? "none" : "auto", parallel_tool_calls: true } : {}),
      ...(thinks(r.model) ? { reasoning: { effort: r.effort }, text: { verbosity: r.verbosity }, include: ["reasoning.encrypted_content"] } : {}),
    });
    let final;
    for await (const e of stream) {
      if (e.type === "response.output_text.delta") yield { delta: e.delta };
      else if (e.type === "response.completed" || e.type === "response.incomplete") final = e.response;
      else if (e.type === "response.failed" || e.type === "error") throw new Error(e.response?.error?.message || e.message || "The model stopped early");
    }
    s.output = final?.output ?? [];
    const u = final?.usage;
    return { calls: s.output.filter((o) => o.type === "function_call").map((c) => ({ id: c.call_id, name: c.name, args: c.arguments })), usage: { input: u?.input_tokens ?? 0, cached: u?.input_tokens_details?.cached_tokens ?? 0, output: u?.output_tokens ?? 0 } };
  },
  answer(s, results) { s.items.push(...s.output, ...results.map((x) => ({ type: "function_call_output", call_id: x.id, output: x.output }))); },
  async json(r) {
    const x = await use(r.connection).responses.create({ model: r.model, instructions: r.instructions, input: [{ role: "user", content: r.text }], store: false, max_output_tokens: 2000, safety_identifier: r.userKey, ...(thinks(r.model) ? { reasoning: { effort: "low" } } : {}), text: { format: { type: "json_schema", name: "reply", strict: true, schema: r.schema } } }, { timeout: 45_000 });
    return { text: x.output_text, usage: { input: x.usage?.input_tokens ?? 0, cached: x.usage?.input_tokens_details?.cached_tokens ?? 0, output: x.usage?.output_tokens ?? 0 } };
  },
  async look(r) {
    const x = await use(r.connection).responses.create({
      model: r.model, instructions: r.instructions, store: false, max_output_tokens: 3000, safety_identifier: r.userKey,
      input: [{ role: "user", content: [{ type: "input_text", text: r.text }, ...r.images.map((b) => ({ type: "input_image", detail: "high", image_url: `data:image/jpeg;base64,${b}` }))] }],
      text: { format: { type: "json_schema", name: "look", strict: true, schema: r.schema } }, ...(thinks(r.model) ? { reasoning: { effort: "low" } } : {}),
    }, { timeout: 60_000 });
    return { text: x.output_text, usage: { input: x.usage?.input_tokens ?? 0, cached: x.usage?.input_tokens_details?.cached_tokens ?? 0, output: x.usage?.output_tokens ?? 0 } };
  },
};

// --- Anthropic Messages ---

const effort = (e) => (e === "none" ? "low" : e);
const takesEffort = (model) => !/haiku-4|sonnet-4-[0-5]|claude-3/.test(model);
const claudeUsage = (u) => ({ input: (u?.input_tokens ?? 0) + (u?.cache_read_input_tokens ?? 0) + (u?.cache_creation_input_tokens ?? 0), cached: u?.cache_read_input_tokens ?? 0, output: u?.output_tokens ?? 0 });
const anthropic = {
  begin: (r) => ({ messages: turns(r.input) }),
  async *turn(s, r) {
    const stream = use(r.connection).messages.stream({
      // Thinking counts towards the ceiling, so leave room above the reply itself.
      model: r.model, max_tokens: r.maxTokens + 8000,
      // The persona never changes, so it is cached. The person's details follow it.
      system: [{ type: "text", text: r.instructions, cache_control: { type: "ephemeral" } }, ...system(r.input).map((text, i) => ({ type: "text", text, ...(i ? {} : { cache_control: { type: "ephemeral" } }) }))],
      messages: s.messages, metadata: { user_id: r.userKey },
      ...(r.tools ? { tools: toolSpecs.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })), ...(r.last ? { tool_choice: { type: "none" } } : {}) } : {}),
      ...(takesEffort(r.model) ? { output_config: { effort: effort(r.effort) } } : {}),
    });
    for await (const e of stream) if (e.type === "content_block_delta" && e.delta.type === "text_delta") yield { delta: e.delta.text };
    const m = await stream.finalMessage();
    if (m.stop_reason === "refusal") throw refused(m.stop_details?.category ?? "refusal");
    s.output = m.content;
    // Only a turn that stopped to use tools carries complete, valid calls.
    const calls = m.stop_reason === "tool_use" ? m.content.filter((b) => b.type === "tool_use").map((b) => ({ id: b.id, name: b.name, args: JSON.stringify(b.input) })) : [];
    return { calls, usage: claudeUsage(m.usage) };
  },
  answer(s, results) { s.messages.push({ role: "assistant", content: s.output }, { role: "user", content: results.map((x) => ({ type: "tool_result", tool_use_id: x.id, content: x.output, ...(x.failed ? { is_error: true } : {}) })) }); },
  async json(r) {
    const m = await use(r.connection).messages.create({ model: r.model, max_tokens: 8000, system: r.instructions, messages: [{ role: "user", content: r.text }], output_config: { format: { type: "json_schema", schema: r.schema }, ...(takesEffort(r.model) ? { effort: "low" } : {}) } }, { timeout: 60_000 });
    if (m.stop_reason !== "end_turn") throw new Error(`No usable JSON: ${m.stop_reason}`);
    return { text: m.content.filter((b) => b.type === "text").map((b) => b.text).join(""), usage: claudeUsage(m.usage) };
  },
  async look(r) {
    const content = [...r.images.map((data) => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data } })), { type: "text", text: r.text }];
    const m = await use(r.connection).messages.create({ model: r.model, max_tokens: 8000, system: r.instructions, messages: [{ role: "user", content }], output_config: { format: { type: "json_schema", schema: r.schema }, ...(takesEffort(r.model) ? { effort: "low" } : {}) } }, { timeout: 60_000 });
    if (m.stop_reason !== "end_turn") throw new Error(`No usable JSON: ${m.stop_reason}`);
    return { text: m.content.filter((b) => b.type === "text").map((b) => b.text).join(""), usage: claudeUsage(m.usage) };
  },
};

// --- OpenAI-style chat: Gemini, DeepSeek, GLM, NVIDIA, OpenRouter, Ollama and the rest ---

const plain = new Set(); // models that turned out not to accept tools
const named = (r) => `${r.connection.prefix ?? ""}${r.model}`;
const chat = {
  begin: (r) => ({ messages: [{ role: "system", content: [r.instructions, ...system(r.input)].join("\n\n") }, ...turns(r.input)] }),
  async *turn(s, r) {
    const ref = `${r.connection.id}/${r.model}`;
    const ask = (tools) => use(r.connection).chat.completions.create({ model: named(r), messages: s.messages, stream: true, stream_options: { include_usage: true }, max_tokens: r.maxTokens + 2000, ...(tools ? { tools: toolSpecs.map(({ name, description, parameters }) => ({ type: "function", function: { name, description, parameters } })), tool_choice: "auto" } : {}) });
    const wants = r.tools && !r.last && !plain.has(ref);
    let stream;
    try { stream = await ask(wants); } catch (err) {
      if (!wants || ![400, 404, 422].includes(err?.status) || !/tool|function/i.test(err?.message ?? "")) throw err;
      plain.add(ref);
      stream = await ask(false);
    }
    const hide = thoughts();
    const calls = [];
    let said = "", thought = "", usage;
    for await (const chunk of stream) {
      if (chunk.usage) usage = chunk.usage;
      const d = chunk.choices?.[0]?.delta;
      if (!d) continue;
      if (d.reasoning_content) thought += d.reasoning_content;
      if (d.content) { const t = hide.push(d.content); if (t) { said += t; yield { delta: t }; } }
      for (const c of d.tool_calls ?? []) {
        const at = c.index ?? calls.length;
        const have = (calls[at] ??= { id: c.id || `call_${at}`, type: "function", function: { name: "", arguments: "" } });
        if (c.id) have.id = c.id;
        if (c.function?.name) have.function.name = c.function.name;
        have.function.arguments += c.function?.arguments ?? "";
        if (c.extra_content) have.extra_content = c.extra_content; // Gemini needs its signature back
      }
    }
    const rest = hide.end();
    if (rest) { said += rest; yield { delta: rest }; }
    const made = calls.filter((c) => c?.function.name);
    s.output = { role: "assistant", content: said || null, ...(thought ? { reasoning_content: thought } : {}), ...(made.length ? { tool_calls: made } : {}) };
    return { calls: made.map((c) => ({ id: c.id, name: c.function.name, args: c.function.arguments })), usage: { input: usage?.prompt_tokens ?? 0, cached: usage?.prompt_tokens_details?.cached_tokens ?? usage?.prompt_cache_hit_tokens ?? 0, output: usage?.completion_tokens ?? 0 } };
  },
  answer(s, results) { s.messages.push(s.output, ...results.map((x) => ({ role: "tool", tool_call_id: x.id, content: x.output }))); },
  look(r) { return chat.json({ ...r, text: [{ type: "text", text: r.text }, ...r.images.map((b) => ({ type: "image_url", image_url: { url: `data:image/jpeg;base64,${b}` } }))] }); },
  async json(r) {
    const messages = [{ role: "system", content: `${r.instructions}\n\nReply with one JSON object and nothing else. It must match this schema:\n${JSON.stringify(r.schema)}` }, { role: "user", content: r.text }];
    const ask = (o) => use(r.connection).chat.completions.create({ model: named(r), messages, max_tokens: 4000, ...o }, { timeout: 60_000 });
    const x = await ask({ response_format: { type: "json_object" } }).catch((e) => { if ([400, 422].includes(e?.status)) return ask({}); throw e; });
    const text = (x.choices?.[0]?.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "");
    return { text: /\{[\s\S]*\}/.exec(text)?.[0] ?? "", usage: { input: x.usage?.prompt_tokens ?? 0, cached: 0, output: x.usage?.completion_tokens ?? 0 } };
  },
};

/** Some open models write their reasoning inline, between <think> tags. It is never shown. */
export function thoughts() {
  let held = "", inside = false;
  return {
    push(t) {
      held += t;
      let out = "";
      for (;;) {
        const tag = inside ? "</think>" : "<think>";
        const at = held.indexOf(tag);
        if (at >= 0) { if (!inside) out += held.slice(0, at); held = held.slice(at + tag.length); inside = !inside; if (!inside) held = held.replace(/^\s+/, ""); continue; }
        // Keep back anything that could be the start of a tag.
        let keep = Math.min(tag.length - 1, held.length);
        while (keep && !tag.startsWith(held.slice(-keep))) keep--;
        if (!inside) out += held.slice(0, held.length - keep);
        held = held.slice(held.length - keep);
        return out;
      }
    },
    end() { const t = inside ? "" : held; held = ""; return t; },
  };
}

export const ADAPTERS = { responses, anthropic, chat };

const NOT_CHAT = /embed|whisper|tts|image|audio|realtime|moderation|transcri|dall-e|sora|live|rerank|guard|safety|reward|ocr|parse|clip|retriev|translate|lyria|veo|imagen|aqa|codex|cyber|healthcare|rosalind/i;
/** Models this account can use, newest first where the service says so. */
export async function listModels(c) {
  if (c.cloud) return []; // Google Cloud doesn't list models to a key
  const found = [];
  for await (const m of use(c).models.list({}, { timeout: 15_000, maxRetries: 0 })) {
    found.push({ id: String(m.id).replace(/^models\//, ""), at: m.created ?? Date.parse(m.created_at ?? "") / 1000 ?? 0 });
    if (found.length >= 1500) break;
  }
  return found.filter((m) => !NOT_CHAT.test(m.id)).sort((a, b) => (b.at || 0) - (a.at || 0) || a.id.localeCompare(b.id)).map((m) => m.id);
}
