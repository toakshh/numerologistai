// Translated text for the server: greetings, care messages and refusals.
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./config.js";
import { fill } from "./engine/core.js";
import { langOf } from "./languages.js";

const books = new Map([["en", {}]]);
export function book(lang) {
  const l = langOf(lang);
  if (!books.has(l)) { try { books.set(l, JSON.parse(fs.readFileSync(path.join(ROOT, "locales", `${l}.json`), "utf8"))); } catch { books.set(l, {}); } }
  return books.get(l);
}
/** t("Hello {name}", { name }) in the given language, or English where a line is missing. */
export const translator = (lang) => (text, vars) => fill(text, vars, book(lang));
