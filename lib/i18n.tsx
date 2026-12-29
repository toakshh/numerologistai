// The app's own words in the chosen language. English text is the key, so a
// missing line simply shows in English.

import { Fragment, type ReactNode } from "react";
import { fill } from "@engine";
import { LANGUAGES, langOf } from "@/backend/languages.js";

export type Lang = keyof typeof LANGUAGES;
export const languages = Object.entries(LANGUAGES) as [Lang, (typeof LANGUAGES)["en"]][];
export { langOf };

type Line = { t: string; v?: unknown };
let lang: Lang = "en";
let book: Record<string, string> = {};

const BOOKS: Record<Exclude<Lang, "en">, () => Promise<{ default: Record<string, string> }>> = {
  hi: () => import("@/backend/locales/hi.json"), "hi-Latn": () => import("@/backend/locales/hi-Latn.json"), bn: () => import("@/backend/locales/bn.json"), gu: () => import("@/backend/locales/gu.json"),
  kn: () => import("@/backend/locales/kn.json"), mai: () => import("@/backend/locales/mai.json"), mr: () => import("@/backend/locales/mr.json"), ta: () => import("@/backend/locales/ta.json"),
  te: () => import("@/backend/locales/te.json"), es: () => import("@/backend/locales/es.json"), fr: () => import("@/backend/locales/fr.json"),
};
export async function loadLanguage(next: Lang) {
  book = next === "en" ? {} : (await BOOKS[next]()).default;
  lang = next;
  document.documentElement.lang = next;
}
export const currentLang = () => lang;

/** Translate a line, filling {blanks}. Call it while rendering, not when a file loads. */
export const t = (text: string | Line, vars?: Record<string, unknown>): string => fill(text as string, vars, book);
/** Marks a line for translation without translating it yet, for lists defined outside a component. */
export const m = <T extends string>(text: T) => text;
/** Like t(), for lines with <b>bold</b> parts. */
export function rich(text: string, vars?: Record<string, unknown>): ReactNode {
  return t(text, vars).split(/<b>(.*?)<\/b>/).map((part, i) => (i % 2 ? <b key={i}>{part}</b> : <Fragment key={i}>{part}</Fragment>));
}

// Dates in the reader's language, always with the digits 0 to 9: they are what is being counted.
const locale = () => `${LANGUAGES[lang].locale}-u-nu-latn`;
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
const show = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale(), { timeZone: "UTC", ...o }).format(utc(iso));
export const longDate = (iso: string) => show(iso, { day: "numeric", month: "long", year: "numeric" });
export const dayMonth = (iso: string) => show(iso, { day: "numeric", month: "long" });
export const monthOf = (iso: string) => show(iso, { month: "long" });
export const weekdayOf = (iso: string, width: "long" | "narrow" | "short" = "long") => show(iso, { weekday: width });
export const stamp = (at: number, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale(), o).format(at);
export const listOf = (items: (string | number)[]) => new Intl.ListFormat(locale(), { type: "conjunction" }).format(items.map(String));
