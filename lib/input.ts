// What leaves the app is tidied here. The server checks everything again: this
// only keeps mistakes and pasted rubbish from getting that far.

const HIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const AS_TYPED = new Set(["password", "idToken", "left", "right"]);

/** Names and short labels never need brackets, slashes or code punctuation. */
export const plain = (s: string) => s.replace(HIDDEN, "").replace(/[<>{}[\]\\|`$=;^~]/g, "");

/** Removes invisible characters from everything in a request body, except what must be sent exactly as typed. */
export function tidy(v: unknown, key = ""): unknown {
  if (typeof v === "string") return AS_TYPED.has(key) ? v : v.replace(HIDDEN, "");
  if (Array.isArray(v)) return v.map((x) => tidy(x));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidy(x, k)]));
  return v;
}
