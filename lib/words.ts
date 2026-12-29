// Finds number names inside Anka's replies so they can be tapped for their working.

import { NUMBER_INFO } from "@engine";
import { currentLang, t } from "./i18n";
import type { Chart } from "./store";

export type NumberKey = keyof typeof NUMBER_INFO;
export type Piece = string | { text: string; key: NumberKey };

export function valueOf(chart: Chart, key: NumberKey): number | null {
  const i = chart.indian as any, w = chart.western as any;
  return (i[key] ?? w[key])?.value ?? null;
}
export const howOf = (chart: Chart, key: NumberKey): string => ((chart.indian as any)[key] ?? (chart.western as any)[key])?.how ?? "";

const KEYS: NumberKey[] = ["mulank", "bhagyank", "naamank", "kua", "lifePath", "expression", "soulUrge"];
const safe = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
let finder: { lang: string; re: RegExp } | null = null;
/** Number names in English and in the current language, with their value if it follows. */
function find() {
  if (finder?.lang === currentLang()) return finder.re;
  const names = KEYS.map((k) => { const en = NUMBER_INFO[k].label, own = t(en); return `(?<${k}>${[...new Set([own, en])].map(safe).join("|")})`; });
  finder = { lang: currentLang(), re: new RegExp(`(?<![\\p{L}\\p{M}])(?:${names.join("|")})(?![\\p{L}\\p{M}])(?:\\s+(?:is\\s+)?\\d{1,2}(?!\\d))?`, "gu") };
  return finder.re;
}

/** Only marks a name when it is alone or carries this person's own value. */
export function pieces(text: string, chart: Chart): Piece[] {
  const out: Piece[] = [];
  let at = 0;
  for (const m of text.matchAll(find())) {
    const key = KEYS.find((k) => m.groups?.[k])!;
    const said = /\d+$/.exec(m[0])?.[0];
    const own = valueOf(chart, key);
    const before = text.slice(Math.max(0, m.index - 3), m.index);
    if (own === null || (said && Number(said) !== own) || /['’]s\s$/.test(before)) continue;
    if (m.index > at) out.push(text.slice(at, m.index));
    out.push({ text: m[0], key });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

export type Block = { type: "h" | "p"; text: string } | { type: "ul"; items: string[] };
/** The small part of Markdown that written readings use. */
export function blocks(text: string): Block[] {
  const out: Block[] = [];
  for (const raw of text.split(/\n+/)) {
    const line = raw.trim().replace(/\*\*(.+?)\*\*/g, "$1");
    if (!line) continue;
    const bullet = /^[-*•]\s+(.*)/.exec(line);
    const last = out.at(-1);
    if (bullet) { if (last?.type === "ul") last.items.push(bullet[1]); else out.push({ type: "ul", items: [bullet[1]] }); }
    else if (/^#{1,4}\s/.test(line)) out.push({ type: "h", text: line.replace(/^#+\s*/, "") });
    else out.push({ type: "p", text: line });
  }
  return out;
}
