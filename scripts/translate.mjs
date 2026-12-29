// Finds every line the app shows and fills in what each language is missing.
//   npm run translate            all languages
//   npm run translate -- hi ta   only these
// Lines you have edited by hand in backend/locales are never overwritten.
// Uses OPENAI_API_KEY from backend/.env. A full run of eleven languages costs a dollar or two; later runs only do new lines.

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { catalog } from "../backend/engine/index.js";
import { LANGUAGES } from "../backend/languages.js";

const need = createRequire(path.resolve("backend/package.json"));
const ts = createRequire(import.meta.url)("typescript");
need("dotenv").config({ path: "backend/.env", quiet: true });
const OpenAI = need("openai");
const MODEL = process.env.TRANSLATE_MODEL || "gpt-6.1-terra", CARE_MODEL = process.env.TRANSLATE_CARE_MODEL || "gpt-5.5";

const found = new Set(catalog());
const wordy = (s) => /[A-Za-z]{2,}/.test(s) && s !== "user"; // "user" is a field name in the code
/** Every string handed to t(), m(), rich() or say(), and every message the server can send the app. */
function scan(file) {
  const sf = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const take = (n) => { if (ts.isStringLiteralLike(n)) { if (wordy(n.text)) found.add(n.text); } else if (ts.isElementAccessExpression(n)) take(n.expression); else if (ts.isPropertyAssignment(n)) take(n.initializer); else if (ts.isConditionalExpression(n)) { take(n.whenTrue); take(n.whenFalse); } else if (ts.isObjectLiteralExpression(n) || ts.isParenthesizedExpression(n) || ts.isBinaryExpression(n) || ts.isAsExpression(n) || ts.isArrayLiteralExpression(n)) ts.forEachChild(n, take); };
  const server = file.startsWith("backend");
  const visit = (n) => {
    if (ts.isCallExpression(n)) {
      const f = n.expression.getText(sf);
      if (["t", "m", "rich", "say", "s.t", "ctx.t"].includes(f) && n.arguments[0]) take(n.arguments[0]);
      if (server && /^z\.|\.(min|max|regex|refine|pipe)$|^limit(All)?$|^z\.literal$/.test(f)) n.arguments.forEach((a) => { if (ts.isStringLiteralLike(a) || ts.isObjectLiteralExpression(a)) take(a); });
    }
    if (server && ts.isNewExpression(n) && n.expression.getText(sf) === "Stop" && n.arguments?.[2]) take(n.arguments[2]);
    ts.forEachChild(n, visit);
  };
  visit(sf);
}
for (const d of ["components", "lib", "app"]) for (const f of fs.readdirSync(d)) if (/\.tsx?$/.test(f)) scan(path.join(d, f));
for (const f of ["backend/conversation.js", "backend/routes/app.js", "backend/routes/http.js", "backend/shield.js"]) scan(f);
const { CARE, DEFLECT, REFUSAL, helpFor } = await import("../backend/brain/guard.js");
const { DEFAULT_TOPICS } = await import("../backend/topics.js");
const mail = fs.readFileSync("backend/mail.js", "utf8");
for (const x of [REFUSAL, DEFLECT, "Too many unusual requests from your network. Try again later.", "Something went wrong on our side. Try again.", ...DEFAULT_TOPICS.flatMap((x) => [x.title, x.line])]) found.add(x);
for (const zone of ["Asia/Kolkata", "America/Chicago", "America/Toronto", "Europe/London", "Australia/Sydney", "Pacific/Auckland"]) { const h = helpFor(zone); found.add(h.link.label); h.lines.forEach((l) => found.add(l.label)); }
for (const s of ts.createSourceFile("m.js", mail, ts.ScriptTarget.Latest, true).statements) (function walk(n) { if (ts.isStringLiteral(n) && / /.test(n.text) && /[a-z]{3}/.test(n.text) && !/[<{]div|smtp|sans/.test(n.text)) found.add(n.text); ts.forEachChild(n, walk); })(s);
found.delete("OpenAI"); for (const x of [...found]) if (/^[a-z]+(-[a-z]+)+$/.test(x) || /^(use client|on|open|done)$/.test(x)) found.delete(x);
const lines = [...found].sort();
if (process.argv.includes("--list")) { console.log(lines.join("\n")); process.exit(0); }

const blanks = (s) => [...(s.match(/\{\w+\}|<\/?b>/g) ?? [])].sort().join();
const GUIDE = (l) => `You translate the interface of a numerology app called Numerologist AI into ${l.ai}. Its guide is Anka, a warm, plain-spoken woman who speaks to one adult.

You get a JSON object of id to English. Return a JSON object with the same ids and the translations.
- Write what a native speaker would naturally say in a good app today. Never word for word. Everyday words over formal or Sanskritised ones. Keep it about as short as the English, above all for buttons and labels of one to three words.
- Address the reader politely but warmly, the same way throughout (Hindi, Marathi, Maithili: "aap" forms; Spanish: "tú"; French: "tu"; the usual polite form elsewhere).
- Anka speaks as a woman. Avoid guessing the reader's gender: rephrase to stay neutral where the grammar allows.
- Keep every {blank} and <b></b> exactly, moving them to where the sentence needs them. Keep digits 0 to 9. Keep "Anka", "Numerologist AI", "AI" and "Google" in a natural form for the script.
- Terms: Mulank, Bhagyank, Naamank, Mahadasha, Antardasha and Kua are Indian numerology terms, so use their native spelling. Write planets, weekdays and directions with their usual names. Rahu and Ketu are names. Life Path, Expression, Soul Urge, Pinnacle: use a natural equivalent, and the same one everywhere.
- Short words, in context: "You" is the tab with the person's own profile. "Face" is the direction to face. "Will", "Mind", "Heart", "Hands", "Vision", "Action", "Fortune" and "Property" are lines of strength in a grid ("Will" is willpower). "Light" and "Dark" are screen appearance, "Automatic" follows the phone. "Carry with you" heads a list of a lucky colour and numbers. "Skip" declines a question. "Leader", "Feeler", "Teacher", "Builder", "Mover", "Carer", "Seeker", "Keeper", "Fighter", "Listener", "Healer" are kinds of person, so use gender-neutral nouns where you can. "Begin", "Listen", "Express", "Build", "Move", "Care", "Look in", "Earn", "Release" are one-word themes for a year. "nature" and "road" are what the first and second numbers stand for. "open", "steady" and "slower" describe years. "times" counts how often a digit appears. A "reading" is a written numerology reading.
- "Loops", "dips" and "the line" describe a line drawn on screen. "The nine dots" are dots on a 3 by 3 grid.
- Don't use an em dash.${l.name === "Hinglish" ? "\n- Hinglish means Roman letters only. Write as friends text each other, keeping common English words." : ""}${l.name === "Maithili" ? "\n- This must be real Maithili (अछि, छथि, अहाँ, नहि), not Hindi." : ""}`;

const ai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, maxRetries: 4, timeout: 180_000 });
const spent = { input: 0, output: 0 };
async function batch(l, chunk, model) {
  const ask = Object.fromEntries(chunk.map((s, i) => [`k${i}`, s]));
  const r = await ai.responses.create({ model, instructions: GUIDE(l), input: JSON.stringify(ask), store: false, reasoning: { effort: "low" }, max_output_tokens: 24_000, text: { format: { type: "json_schema", name: "lines", strict: true, schema: { type: "object", additionalProperties: false, required: Object.keys(ask), properties: Object.fromEntries(Object.keys(ask).map((k) => [k, { type: "string" }])) } } } });
  spent.input += r.usage.input_tokens; spent.output += r.usage.output_tokens;
  const out = JSON.parse(r.output_text), good = {};
  chunk.forEach((s, i) => { const v = out[`k${i}`]?.trim().replace(/\s*\u2014\s*/g, ", "); if (v && blanks(v) === blanks(s)) good[s] = v; });
  return good;
}
const only = process.argv.slice(2).filter((a) => a in LANGUAGES);
const started = Date.now();
await Promise.all((only.length ? only : Object.keys(LANGUAGES)).filter((c) => c !== "en").map(async (code) => {
  const file = `backend/locales/${code}.json`, l = LANGUAGES[code];
  const book = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  for (const k of Object.keys(book)) if (!found.has(k) && k !== CARE) delete book[k];
  const save = () => fs.writeFileSync(file, `${JSON.stringify(Object.fromEntries(Object.entries(book).sort(([a], [b]) => (a < b ? -1 : 1))), null, 1)}\n`);
  for (let round = 0; round < 3; round++) {
    const missing = lines.filter((s) => !book[s]);
    if (!missing.length) break;
    const chunks = Array.from({ length: Math.ceil(missing.length / 45) }, (_, i) => missing.slice(i * 45, i * 45 + 45));
    await Promise.all(chunks.map(async (c) => { try { Object.assign(book, await batch(l, c, MODEL)); save(); } catch (e) { console.error(code, e.status ?? "", e.message.slice(0, 160)); } }));
  }
  // The message to someone in distress gets the best model.
  if (!book[CARE]) try { Object.assign(book, await batch(l, [CARE], CARE_MODEL)); } catch (e) { console.error(code, "care", e.message); }
  save();
  const left = [...lines, CARE].filter((s) => !book[s]).length;
  console.log(`${l.name}: ${Object.keys(book).length} lines${left ? `, ${left} still missing` : ""}`);
}));
console.log(`${Math.round((Date.now() - started) / 1000)} s. Tokens: ${spent.input} in, ${spent.output} out.`);
