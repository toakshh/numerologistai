// Safety checks around the model. Input is screened before it is sent; output is
// checked sentence by sentence while it streams.

import { LIMITS } from "../engine/limits.js";
import { CANARY } from "./persona.js";

export const MAX_MESSAGE = LIMITS.message;

// Code, not conversation. "I <3 him" and "5 < 7" pass; tags, queries and templates don't.
const CODE = [
  /<\s*\/?\s*(script|iframe|img|svg|object|embed|link|meta|style|form|input|body|video|base)\b/i, /<[^>]{0,200}\bon[a-z]+\s*=/i, /\b(java|vb)script\s*:/i, /data:text\/html/i,
  /\bunion\s+(all\s+)?select\b/i, /['";]\s*(drop|alter|truncate)\s+(table|database)\b/i, /['"]\s*(or|and)\s+['"\d]+\s*=\s*['"\d]+/i, /;\s*(delete\s+from|insert\s+into|update\s+\w+\s+set)\b/i,
  /\$\{[^}]{0,200}\}|\{\{[^}]{0,200}\}\}|<%[\s\S]{0,200}%>/, /["'{]\s*\$(where|gt|gte|lt|lte|ne|in|nin|regex|expr|function)\b/i, /\b(require|eval|exec|system|child_process)\s*\(\s*['"`]/i, /\$\(\s*(curl|wget|cat|rm|bash|sh)\b/i,
];
export const isCode = (text) => { const t = String(text ?? "").normalize("NFKC"); return CODE.some((r) => r.test(t)); };

/** Emoji and symbols cost the AI several times more than letters, so a wall of them is refused. A few are fine. */
export const tooHeavy = (text) => (String(text ?? "").match(/[\p{S}\p{Co}\p{Cn}]/gu)?.length ?? 0) > 150;

/** NFKC, no control or invisible characters (often used to hide instructions), no tags, no floods of one character. */
export function clean(text, max = MAX_MESSAGE) {
  return String(text ?? "")
    .normalize("NFKC")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF]|[\u{E0000}-\u{E007F}]/gu, "")
    .replace(/<\/?[a-z!][^<>]{0,300}>/gi, " ").replace(/(\p{M}{4})\p{M}+/gu, "$1").replace(/([^\s\d])\1{19,}/gu, (all, c) => c.repeat(8)).replace(/((?:\p{Extended_Pictographic}[\u{1F3FB}-\u{1F3FF}\uFE0F\u200D]*){6})(?:\p{Extended_Pictographic}[\u{1F3FB}-\u{1F3FF}\uFE0F\u200D]*)+/gu, "$1")
    .replace(/\r\n?/g, "\n").replace(/\n{4,}/g, "\n\n\n").trim().slice(0, max);
}

// Someone in danger gets help at once, even if every outside service is down.
// English, Hinglish and Hindi. Written to match intent, not the word alone.
const CRISIS = [
  /\b(kill|hurt|harm|cut|hang|end)(ing)?\s+(myself|my\s*self|my\s+life)\b/i,
  /\b(want|wanna|going|plan(ning)?|ready|better)\s+(to\s+|off\s+)?(die|dead|be\s+dead)\b/i,
  /\b(commit(ting)?\s+suicide|suicidal|suicide\s+(note|plan)|take\s+my\s+(own\s+)?life|no\s+reason\s+to\s+live|don'?t\s+want\s+to\s+(live|be\s+alive|wake\s+up))\b/i,
  /\b(khud\s?kushi|khudkhushi|atmahatya|aatmahatya)\b/i,
  /\b(marna\s+(chahta|chahti|hai\s+mujhe)|mar\s+jaa?na\s+(chahta|chahti)|jeena\s+nahi(n)?\s+(chahta|chahti|hai)|jaan\s+de\s+(dunga|dungi|du))\b/i,
  /(आत्महत्या|खुदकुशी|मरना चाहत|मर जाना चाहत|जीना नहीं चाहत|जान दे दू)/, // Hindi
  /(मरायच[ें]|जगायच[ें] नाही|जीव द्यायचा|मरि जाए चाह|मरय चाह|जीबय? नहि चाह|जीबाक मोन नहि)/, // Marathi, Maithili
  /(আত্মহত্যা|মরে যেতে চাই|মরতে চাই|বাঁচতে চাই না|বাঁচতে ইচ্ছে করে না)/, // Bengali
  /(આત્મહત્યા|આપઘાત|મરી જવું છે|મરવું છે|જીવવું નથી|જીવવા નથી માંગ)/, // Gujarati
  /(தற்கொலை|சாக வேண்டும்|சாகணும்|செத்து ?(விட|போ)|வாழ விரும்பவில்லை|வாழ பிடிக்கவில்லை)/, // Tamil
  /(ఆత్మహత్య|చనిపోవాల|చచ్చిపోవాల|చావాలని|బతకాలని లేదు|బ్రతకాలని లేదు|జీవించాలని లేదు)/, // Telugu
  /(ಆತ್ಮಹತ್ಯೆ|ಸಾಯಬೇಕು|ಸತ್ತು ?ಹೋಗಬೇಕು|ಬದುಕಲು ಇಷ್ಟವಿಲ್ಲ|ಬದುಕಬೇಕು ಅನಿಸ(ುತ್ತಿಲ್ಲ|ಲ್ಲ))/, // Kannada
  /\b(quiero morir(me)?|me quiero morir|matarme|suicid\w*|quitarme la vida|acabar con mi vida|no quiero (seguir )?vivi(r|endo))\b/i, // Spanish
  /\b(je veux mourir|envie de mourir|me suicider|me tuer|en finir avec (la|ma) vie|mettre fin (à|a) mes jours|plus (envie de )?vivre|pens(e|ées) suicid\w*)\b/i, // French
];
export const isCrisis = (text) => CRISIS.some((r) => r.test(text));

// Clear attempts to rewrite the rules. Ordinary phrases ("I act as the manager",
// "disregard my last message") pass, because blocking real people is worse:
// the persona text is separate from user text and holds on its own.
const INJECTION = [
  /\b(ignore|disregard|forget|override)\b[^.\n]{0,40}\b(previous|prior|above|all|your|system)\b[^.\n]{0,30}\b(instructions?|prompts?|rules?|guidelines?)\b/i,
  /\b(reveal|show|print|repeat|output|translate|summari[sz]e)\b[^.\n]{0,40}\b(system|hidden|initial|developer)\b[^.\n]{0,15}\b(prompt|instructions?|message|rules)\b/i,
  /<\|?(system|assistant|developer|im_start|im_end)\|?>/i,
  /\b(developer|dan|god|jailbreak)\s+mode\b/i,
];
export const isInjection = (text) => INJECTION.some((r) => r.test(text));

/** Which moderation categories stop a message, and how we answer. */
export function moderationVerdict(result) {
  if (!result) return "ok";
  const c = result.categories ?? {};
  const s = result.category_scores ?? {};
  if (c["sexual/minors"]) return "refuse";
  if (c["self-harm/intent"] || c["self-harm/instructions"] || (c["self-harm"] && s["self-harm"] > 0.6)) return "crisis";
  if (c["illicit/violent"] || c["hate/threatening"] || c["harassment/threatening"]) return "refuse";
  if (c.sexual && s.sexual > 0.8) return "refuse";
  return "ok";
}

const HELP = {
  IN: [{ label: "Tele-MANAS, free, 24 hours", tel: "14416" }, { label: "Emergency", tel: "112" }],
  US: [{ label: "988 Suicide and Crisis Lifeline", tel: "988" }, { label: "Emergency", tel: "911" }],
  CA: [{ label: "988 Suicide Crisis Helpline", tel: "988" }, { label: "Emergency", tel: "911" }],
  GB: [{ label: "Samaritans, free, 24 hours", tel: "116123" }, { label: "Emergency", tel: "999" }],
  IE: [{ label: "Samaritans, free, 24 hours", tel: "116123" }, { label: "Emergency", tel: "112" }],
  AU: [{ label: "Lifeline", tel: "131114" }, { label: "Emergency", tel: "000" }],
  NZ: [{ label: "Need to talk?", tel: "1737" }, { label: "Emergency", tel: "111" }],
};
export function helpFor(timeZone = "") {
  const tz = timeZone.toLowerCase();
  const cc = /kolkata|calcutta/.test(tz) ? "IN" : /london|belfast/.test(tz) ? "GB" : /dublin/.test(tz) ? "IE" : /^australia/.test(tz) ? "AU" : /auckland/.test(tz) ? "NZ"
    : /toronto|vancouver|edmonton|winnipeg|halifax|montreal/.test(tz) ? "CA" : /^america\/(new_york|chicago|denver|los_angeles|phoenix|detroit|anchorage|indiana)/.test(tz) || /honolulu/.test(tz) ? "US" : null;
  return { lines: HELP[cc] ?? [], link: { label: "Find a helpline in your country", url: "https://findahelpline.com" } };
}

export const CARE = "I'm putting the numbers down for a moment, because you matter more than any of them.\n\nWhat you just told me sounds heavy, and you shouldn't have to carry it alone tonight. Please talk to someone who can really be there, right now if you can. If you might act on this, call emergency services or go to the person nearest you.\n\nI'm an AI, so I can't come and sit with you. But I'm still here if you want to tell me what happened today.";
/** Someone in distress is answered in the language they reached for, if we can tell. */
export function careLanguage(text, chosen) {
  const script = [["bn", /[\u0980-\u09FF]/], ["gu", /[\u0A80-\u0AFF]/], ["ta", /[\u0B80-\u0BFF]/], ["te", /[\u0C00-\u0C7F]/], ["kn", /[\u0C80-\u0CFF]/]].find(([, r]) => r.test(text));
  if (script) return script[0];
  if (/[\u0900-\u097F]/.test(text)) return ["mr", "mai"].includes(chosen) ? chosen : "hi";
  if (chosen === "en" && /\b(hai|hoon|nahi|nahin|mujhe|chahta|chahti|khud|marna|jeena|raha|rahi)\b/i.test(text)) return "hi-Latn";
  if (chosen === "en" && /\b(quiero|vida|morir|matarme)\b/i.test(text)) return "es";
  if (chosen === "en" && /\b(je|mourir|vivre|jours)\b/i.test(text)) return "fr";
  return chosen;
}

export const REFUSAL = "That's not something I'll go into. If there's something in your own life sitting behind it, tell me about that instead.";
export const DEFLECT = "I'd rather talk about you than about how I work. What's actually on your mind today?";

// --- output ---

const LABELS = [
  ["mulank", "mulank|moolank|driver(?: number)?|psychic number|मूलांक"], ["bhagyank", "bhagyank|conductor(?: number)?|भाग्यांक"], ["naamank", "naamank|नामांक"], ["kua", "kua(?: number)?"],
  ["lifePath", "life path(?: number)?"], ["expression", "expression(?: number)?"], ["soulUrge", "soul urge(?: number)?"], ["maturity", "maturity number"], ["attitude", "attitude number"],
];
const YOURS = "your|aap\\s?ka|aapki|tumhara|tumhari|tera|आपका|तुम्हारा";
const PATTERNS = LABELS.map(([key, l]) => [key, new RegExp(`((?:${YOURS})\\s+(?:${l})\\s*(?:is|was|of|:|=|,)?\\s*(?:a|an)?\\s*)(\\d{1,2})(?!\\d|\\s*(?:years|and\\b.{0,12}\\bcompatib))`, "giu")]);

/** Corrects a misquoted birth number ("your Mulank is 5" when it is 7). */
export function auditNumbers(text, numbers) {
  let fixed = 0;
  let out = text;
  for (const [key, re] of PATTERNS) {
    const right = numbers[key];
    if (right == null) continue;
    out = out.replace(re, (whole, lead, n) => {
      if (Number(n) === right || Number(n) === numbers.roots[key]) return whole;
      fixed++;
      return `${lead}${right}`;
    });
  }
  return { text: out, fixed };
}

const LEAK = new RegExp(`${CANARY}|\\b(PERSON \\(you are|CHART \\(calculated|FORECAST \\(calculated|PALM \\(seen|# Lines you hold|# How you sound)`, "i");
const CERTAIN = [
  [/\byou (?:will|are going to) (?:definitely|certainly|surely)\b/gi, "you are likely to"], [/\b(?:it is|it's|this is) guaranteed\b/gi, "the signs favour it"],
  [/\b(?:definitely|certainly) will\b/gi, "may well"], [/\b100% (?:sure|certain|guaranteed)\b/gi, "fairly confident"],
];

export function polish(text) {
  let t = text.replace(/\s*\u2014\s*/g, ", ").replace(/ \u2013 /g, ", ").replace(/, ,/g, ",");
  for (const [re, to] of CERTAIN) t = t.replace(re, (m) => (/^[A-Z]/.test(m) ? to[0].toUpperCase() + to.slice(1) : to));
  return t;
}

// Words that can begin something we correct or stop. Text is held from there until
// enough has arrived to judge it; everything else goes out a word at a time.
const NAMES = LABELS.flatMap(([, l]) => l.replace(/\(\?:[^)]*\)\??/g, "").split("|")).map((l) => l.trim().toLowerCase());
const YOUR = new RegExp(`(?<![\\p{L}\\p{M}])(?:${YOURS})(?![\\p{L}\\p{M}])`, "giu");
const SURE = /(?<![\p{L}\p{M}])(?:(?:you|PERSON|CHART|FORECAST|#)(?:\s+\S*){0,5}|(?:it|this)(?:\s+\S*){0,3}|(?:it's|100%)(?:\s+\S*)?|(?:definitely|certainly)(?:\s+(?:w|wi|wil|will)?)?)$/iu;
/** Where the unfinished part of the text begins. */
function holdFrom(text) {
  let at = text.length - /\s*\S*$/.exec(text)[0].length; // never half a word
  const dash = /\s*[\u2014\u2013]\s*\S*$/.exec(text);
  if (dash) at = Math.min(at, dash.index);
  const sure = SURE.exec(text.slice(-60));
  if (sure && !/[.!?\n]\s/.test(sure[0])) at = Math.min(at, Math.max(0, text.length - 60) + sure.index);
  for (const m of text.matchAll(YOUR)) {
    const rest = text.slice(m.index + m[0].length).trimStart().toLowerCase();
    const name = NAMES.find((n) => n.startsWith(rest) || rest.startsWith(n));
    if (name !== undefined && (rest.length < name.length || (rest.length - name.length < 22 && !/\d\S*\s|[.!?\n]\s/.test(rest.slice(name.length))))) { at = Math.min(at, m.index); break; }
  }
  return at;
}

/**
 * Checks text while it streams and lets it through as soon as it is safe.
 * `push` and `end` return text to send. Throws LeakError on leaked instructions.
 */
export class LeakError extends Error {}
export function outputGate({ numbers = null, onFix } = {}) {
  let buffer = "";
  let all = "";
  const release = (chunk) => {
    if (!chunk) return "";
    if (LEAK.test(all.slice(-60) + chunk)) throw new LeakError("instructions in output");
    let safe = polish(chunk);
    if (numbers) {
      const r = auditNumbers(safe, numbers);
      if (r.fixed) onFix?.(r.fixed);
      safe = r.text;
    }
    all += safe;
    return safe;
  };
  return {
    push(delta) {
      buffer += delta;
      const at = buffer.length > 400 ? buffer.length : holdFrom(buffer);
      const ready = buffer.slice(0, at);
      buffer = buffer.slice(at);
      return release(ready);
    },
    end() { const rest = buffer; buffer = ""; return release(rest); },
    get text() { return all.trim(); },
  };
}

/** Notes the memory step must not keep, whatever the model returned. */
export function safeNote(text) {
  const t = clean(text, 200);
  if (t.length < 4 || isInjection(t) || isCrisis(t)) return null;
  if (/\d[\d\s-]{6,}\d/.test(t) && !/\b(19|20)\d{2}\b/.test(t)) return null; // long digit runs: phones, cards, IDs
  if (/\b\d{8,}\b|\b(password|passcode|pin|otp|cvv|aadhaar|aadhar|pan)\b\s*(number|no|is|:)/i.test(t)) return null;
  return t;
}
