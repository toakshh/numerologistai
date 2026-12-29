// Shared arithmetic for every calculation in the app. Pure functions, no I/O,
// no dependencies, so the same file runs on the server and inside the app.

/** Pythagorean letter values (Western). */
export const PYTHAGOREAN = Object.fromEntries(
  [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map((c, i) => [c, (i % 9) + 1])
);

/** Chaldean letter values (used in Indian name numerology). 9 is never assigned. */
export const CHALDEAN = {
  A: 1, I: 1, J: 1, Q: 1, Y: 1,
  B: 2, K: 2, R: 2,
  C: 3, G: 3, L: 3, S: 3,
  D: 4, M: 4, T: 4,
  E: 5, H: 5, N: 5, X: 5,
  U: 6, V: 6, W: 6,
  O: 7, Z: 7,
  F: 8, P: 8,
};

export const MASTERS = [11, 22, 33];
export const KARMIC_DEBTS = [13, 14, 16, 19];

export function digitSum(n) {
  return [...String(Math.abs(Math.trunc(n)))].reduce((t, d) => t + Number(d), 0);
}

/** Reduce to a single digit. Keeps 11, 22 and 33 when `masters` is true. */
export function reduce(n, masters = false) {
  let v = Math.abs(Math.trunc(n));
  while (v > 9 && !(masters && MASTERS.includes(v))) v = digitSum(v);
  return v;
}

/** "Zoë Mary-Ann" -> ["ZOE", "MARY", "ANN"]. Non-Latin letters are dropped. */
export function nameParts(name) {
  return String(name ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .split(/[\s\-.]+/)
    .map((p) => p.replace(/[^A-Z]/g, ""))
    .filter(Boolean);
}

export const hasLatinLetters = (name) => nameParts(name).join("").length >= 2;

const VOWELS = "AEIOU";

/** Y sounds as a vowel unless it touches another vowel (Mary yes, Maya no). */
export function isVowel(word, i) {
  const c = word[i];
  if (VOWELS.includes(c)) return true;
  if (c !== "Y") return false;
  return !VOWELS.includes(word[i - 1] ?? "_") && !VOWELS.includes(word[i + 1] ?? "_");
}

/** Parse strict YYYY-MM-DD. Returns null for impossible dates. */
export function parseDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? ""));
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  return { y, m: mo, d };
}

export const toIso = ({ y, m, d }) =>
  `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

export function addDays(iso, n) {
  const p = parseDate(iso);
  const t = new Date(Date.UTC(p.y, p.m - 1, p.d + n));
  return toIso({ y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() });
}

/** 0 = Sunday. */
export function weekday(iso) {
  const p = parseDate(iso);
  return new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();
}

export function ageOn(dob, today) {
  const a = parseDate(dob);
  const b = parseDate(today);
  return b.y - a.y - (b.m < a.m || (b.m === a.m && b.d < a.d) ? 1 : 0);
}

/** The person's local calendar date, falling back to UTC for unknown zones. */
export function todayIn(timeZone, now = new Date()) {
  try {
    const p = new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone || "UTC", year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(now);
    const get = (t) => p.find((x) => x.type === t).value;
    return `${get("year")}-${get("month")}-${get("day")}`;
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export function formatDate(iso) {
  const p = parseDate(iso);
  return p ? `${p.d} ${MONTHS[p.m - 1]} ${p.y}` : "";
}
export const monthName = (m) => MONTHS[m - 1];
export const ordinal = (n) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

/** A line with blanks: say("Hello {name}", { name }). Kept apart so it can be translated. */
export const say = (t, v) => ({ t, v });
/** Fills a line from `book`, a map of English to another language. Blanks can hold lines too. */
export function fill(x, vars, book = {}) {
  const [text, v] = typeof x === "string" ? [x, vars] : [x.t, x.v];
  return (book[text] ?? text).replace(/\{(\w+)\}/g, (whole, k) => {
    const val = v?.[k];
    if (val === undefined || val === null) return whole;
    return typeof val === "object" ? fill(val, undefined, book) : typeof val === "string" ? book[val] ?? val : String(val);
  });
}

/** Working shown as plain arithmetic, which reads the same in every language. */
export function working(parts, { masters = false, labels } = {}) {
  let total = parts.reduce((a, b) => a + b, 0);
  let out = parts.map((n, i) => (labels ? `${labels[i]}${n}` : n)).join(" + ");
  if (parts.length > 1) out += ` = ${total}`;
  while (total > 9 && !(masters && MASTERS.includes(total))) {
    const d = [...String(total)].map(Number);
    total = d.reduce((a, b) => a + b, 0);
    out += ` \u2192 ${d.join(" + ")} = ${total}`;
  }
  return out;
}

/** Personal year, month and day. Calendar-year convention in both traditions. */
export function cycles(dob, onIso) {
  const b = parseDate(dob);
  const t = parseDate(onIso);
  const year = reduce(b.d + b.m + reduce(t.y));
  const month = reduce(year + t.m);
  return { year, month, day: reduce(month + t.d) };
}
