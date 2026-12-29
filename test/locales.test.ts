import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { catalog } from "@engine";
import { CARE } from "@/backend/brain/guard.js";
import { LANGUAGES } from "@/backend/languages.js";

const SCRIPT: Record<string, RegExp> = { hi: /[\u0900-\u097F]/, mr: /[\u0900-\u097F]/, mai: /[\u0900-\u097F]/, bn: /[\u0980-\u09FF]/, gu: /[\u0A80-\u0AFF]/, ta: /[\u0B80-\u0BFF]/, te: /[\u0C00-\u0C7F]/, kn: /[\u0C80-\u0CFF]/ };
const blanks = (s: string) => [...(s.match(/\{\w+\}|<\/?b>/g) ?? [])].sort();

describe.each(Object.keys(LANGUAGES).filter((c) => c !== "en"))("%s", (code) => {
  const book: Record<string, string> = JSON.parse(fs.readFileSync(`backend/locales/${code}.json`, "utf8"));
  it("has every line Anka can say without the AI, and the care message", () => {
    expect([...catalog(), CARE].filter((s) => !book[s])).toEqual([]);
  });
  it("keeps every blank, uses the right script, 0 to 9, and no long dashes", () => {
    for (const [en, own] of Object.entries(book)) {
      expect(blanks(own), en).toEqual(blanks(en));
      expect(own, en).not.toMatch(/[\u2014\u0966-\u096F\u09E6-\u09EF\u0AE6-\u0AEF\u0BE6-\u0BEF\u0C66-\u0C6F\u0CE6-\u0CEF]/);
    }
    if (SCRIPT[code]) expect(Object.values(book).filter((v) => SCRIPT[code].test(v)).length / Object.keys(book).length).toBeGreaterThan(0.95);
  });
});
