import test from "node:test";
import assert from "node:assert/strict";
import * as e from "../engine/index.js";
import { essence } from "../engine/western.js";
import { antardasha, kua, mahadasha } from "../engine/indian.js";

const ada = { fullName: "Ada Lovelace", callName: "Ada", dob: "1815-12-10", tradition: "western", gender: "female" };
const chart = (p, on = "2026-12-29") => e.buildChart(p, on);
const person = (dob, extra = {}) => ({ fullName: "Meera Raghunathan", dob, tradition: "indian", ...extra });

test("reduction keeps master numbers only when asked", () => {
  assert.equal(e.reduce(29), 2); assert.equal(e.reduce(29, true), 11);
  assert.equal(e.reduce(1994, true), 5); assert.equal(e.reduce(33, true), 33); assert.equal(e.reduce(0), 0);
});

test("Western numbers match a worked example by hand", () => {
  // Month 12 -> 3, day 10 -> 1, year 1815 -> 15 -> 6. 3 + 1 + 6 = 10 -> 1
  const w = chart(ada).western;
  assert.equal(w.lifePath.value, 1);
  // ADA 1+4+1 = 6. LOVELACE 3+6+4+5+3+1+3+5 = 30 -> 3. 6 + 3 = 9
  assert.equal(w.expression.value, 9);
  // Vowels: A A = 2. O E A E = 17 -> 8. 2 + 8 = 10 -> 1
  assert.equal(w.soulUrge.value, 1);
  // Consonants: D = 4. L V L C = 13 -> 4. 4 + 4 = 8
  assert.equal(w.personality.value, 8);
});

test("master numbers and karmic debts are recognised", () => {
  assert.equal(chart(person("1992-11-29")).western.lifePath.value, 7); // 11 + 11 + 3 = 25 -> 7
  assert.equal(chart(person("1975-04-22")).western.lifePath.value, 3); // 4 + 22 + 22 = 48 -> 12 -> 3
  assert.equal(chart(person("1960-02-02")).western.lifePath.value, 11); // 2 + 2 + 7
  const debt = chart(person("1994-10-16")).western;
  assert.equal(debt.lifePath.value, 4); assert.equal(debt.lifePath.debt, 13); assert.equal(debt.birthday.debt, 16);
});

test("Indian leading numbers and grid", () => {
  const c = chart(person("1994-10-16", { gender: "female" })).indian;
  assert.equal(c.mulank.value, 7); assert.equal(c.bhagyank.value, 4); assert.equal(c.kua.value, 9);
  // 1 6 1 1 9 9 4 from the date, then Mulank 7, Bhagyank 4, Kua 9
  assert.deepEqual(c.loShu.counts, { 1: 3, 2: 0, 3: 0, 4: 2, 5: 0, 6: 1, 7: 1, 8: 0, 9: 3 });
  assert.deepEqual(c.loShu.missing, [2, 3, 5, 8]);
});

test("Mulank joins the grid only when the day has two digits that reduce", () => {
  assert.equal(chart(person("1990-05-07")).indian.loShu.added.length, 1);
  assert.equal(chart(person("1990-05-20")).indian.loShu.added.length, 1);
  assert.equal(chart(person("1990-05-27")).indian.loShu.added.length, 2);
});

test("Kua follows the traditional formula and never returns 5", () => {
  assert.equal(kua(1990, "male"), 1); assert.equal(kua(1990, "female"), 8); assert.equal(kua(2000, "male"), 9);
  assert.equal(kua(1990, "other"), null);
  for (let y = 1900; y < 2030; y++) for (const g of ["male", "female"]) assert.notEqual(kua(y, g), 5);
});

test("Chaldean compounds", () => {
  assert.deepEqual(e.chaldean("Meera"), { compound: 4 + 5 + 5 + 2 + 1, value: 8 });
  assert.equal(e.compoundMeaning(23).tone, "good");
});

test("Mahadasha runs from the birth-day number, each for its own length", () => {
  // Born on a 7: 7 years of 7, then 8 of 8, 9 of 9, 1 of 1, 2 of 2...
  assert.equal(mahadasha("1994-10-16", "2001-10-15").number, 7);
  assert.equal(mahadasha("1994-10-16", "2001-10-16").number, 8);
  assert.equal(mahadasha("1994-10-16", "2009-10-16").number, 9);
  assert.equal(mahadasha("1994-10-16", "2018-10-16").number, 1);
  const m = mahadasha("1994-10-16", "2026-12-29");
  assert.deepEqual([m.number, m.from, m.to], [4, "2024-10-16", "2028-10-15"]);
});

test("Antardasha uses day, month, last two digits of the year and the weekday", () => {
  // 16 Oct 2026 is a Friday (6). 7 + 10 + 26 + 6 = 49 -> 13 -> 4
  assert.equal(antardasha("1994-10-16", "2026-12-29").number, 4);
  assert.equal(antardasha("1994-10-16", "2026-10-15").from, "2025-10-16");
});

test("leap-day birthdays keep working", () => {
  const p = person("2000-02-29");
  for (let y = 2001; y < 2040; y++) { const c = chart(p, `${y}-03-01`); assert.ok(c.now.mahadasha.number >= 1 && c.now.antardasha.number >= 1); }
});

test("personal cycles", () => {
  // 1 + 6 + 1 + 0 + 2026 -> 7 + 1 + 1 = 9
  assert.deepEqual(e.cycles("1994-10-16", "2026-12-29"), { year: 9, month: 3, day: 5 });
});

test("pinnacles tile a lifetime without gaps", () => {
  const p = chart(person("1994-10-16")).western.pinnacles;
  assert.equal(p[0].toAge, 36 - 4);
  for (let i = 1; i < 4; i++) assert.equal(p[i].fromAge, p[i - 1].toAge + 1);
  assert.equal(p[3].toAge, null);
});

test("Y is a vowel only when it stands alone", () => {
  const v = (w) => [...w].filter((_, i) => e.isVowel(w, i)).join("");
  assert.equal(v("MARY"), "AY"); assert.equal(v("MAYA"), "AA"); assert.equal(v("LYNN"), "Y"); assert.equal(v("YASH"), "A");
});

test("names with accents, hyphens and other scripts", () => {
  assert.deepEqual(e.nameParts("Zoë Mary-Ann"), ["ZOE", "MARY", "ANN"]);
  assert.equal(e.hasLatinLetters("मीरा"), false);
  assert.throws(() => chart(person("1994-10-16", { fullName: "मीरा" })), /Latin/);
});

test("impossible dates are refused", () => {
  for (const d of ["2023-02-31", "1994-13-01", "94-10-16", "", null]) assert.equal(e.parseDate(d), null);
});

test("every valid birth date yields a complete chart", () => {
  const start = Date.UTC(1930, 0, 1);
  for (let i = 0; i < 28000; i += 37) {
    const dob = new Date(start + i * 864e5).toISOString().slice(0, 10);
    const c = chart(person(dob, { gender: i % 2 ? "male" : "female" }));
    for (const n of [c.indian.mulank.value, c.indian.bhagyank.value, c.now.year, c.now.month, c.now.day, c.now.antardasha.number]) assert.ok(n >= 1 && n <= 9, `${dob}: ${n}`);
    assert.ok([1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 22, 33].includes(c.western.lifePath.value));
    assert.ok(e.greeting({ ...person(dob), isSelf: true }, c).length > 100);
  }
});

test("checks: phone, plate, name, dates, people", () => {
  const p = person("1994-10-16"), c = chart(p);
  const m = e.checkNumber(c, "mobile", "98200 11223");
  assert.equal(m.compound, 28); assert.equal(m.value, 1);
  assert.equal(e.checkNumber(c, "vehicle", "MH 12 AB 1234").compound, 4 + 5 + 1 + 2 + 1 + 2 + 1 + 2 + 3 + 4);
  assert.equal(e.checkNumber(c, "mobile", "12"), null);
  assert.equal(e.checkName(c, "!!!"), null);
  const dates = e.bestDates(c, p, "2027-01-01", 60, "business");
  assert.equal(dates.length, 5); assert.ok(dates.every((d, i) => !i || d.date > dates[i - 1].date));
  const other = chart(person("1991-03-04"));
  assert.equal(e.compatibility(c, other).score, e.compatibility(other, c).score);
});

test("years ahead always explains its strongest window", () => {
  for (const tradition of e.TRADITIONS) {
    const p = person("1994-10-16", { tradition });
    const { years, windows } = e.yearsAhead(p, chart(p), 2027, 12);
    assert.equal(years.length, 12);
    assert.ok(windows.length && windows.every((w) => w.reasons.length));
  }
  assert.ok(essence("Meera Raghunathan", 32).value > 0);
});

test("working is shown as arithmetic, the same in any language", () => {
  assert.equal(e.working([2, 9]), "2 + 9 = 11 \u2192 1 + 1 = 2"); assert.equal(e.working([2, 9], { masters: true }), "2 + 9 = 11"); assert.equal(e.working([7]), "7");
  assert.equal(chart(person("1994-10-16")).indian.bhagyank.how, "1 + 6 + 1 + 0 + 1 + 9 + 9 + 4 = 31 \u2192 3 + 1 = 4");
  assert.match(e.checkName(chart(person("1994-10-16")), "Anka").how, /^A1 \+ N5 \+ K2 \+ A1 = 9$/);
});
test("translated lines keep their blanks, and missing ones fall back to English", () => {
  const book = { "Hello {name}": "Namaste {name}", Mulank: "\u092e\u0942\u0932\u093e\u0902\u0915" };
  assert.equal(e.fill("Hello {name}", { name: "Mulank" }, book), "Namaste \u092e\u0942\u0932\u093e\u0902\u0915"); assert.equal(e.fill("Bye {name}", { name: 3 }, book), "Bye 3");
  assert.equal(e.fill(e.say("Hello {name}", { name: e.say("Mulank") }), undefined, book), "Namaste \u092e\u0942\u0932\u093e\u0902\u0915");
  assert.ok(e.catalog().length > 300 && e.catalog().every((x) => !x.includes("undefined")));
});

const many = (n, tradition) => { let seed = 5; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648); return Array.from({ length: n }, (_, i) => person(`${1960 + Math.floor(rnd() * 47)}-${String(1 + Math.floor(rnd() * 12)).padStart(2, "0")}-${String(1 + Math.floor(rnd() * 28)).padStart(2, "0")}`, { tradition, fullName: ["Farida Contractor", "Gurpreet Dhaliwal", "Nalini Deshpande"][i % 3] })); };
test("the forecast differs from person to person, and favours no year", () => {
  for (const tradition of e.TRADITIONS) {
    const open = {}, perPerson = new Set(), outlines = new Set(), angles = new Set(), whole = new Set(), people = many(600, tradition);
    for (const p of people) {
      const f = e.forecast(p, chart(p), "2026-12-29"), mine = f.years.filter((y) => y.tone === "open");
      mine.forEach((y) => { open[y.year] = (open[y.year] ?? 0) + 1; }); perPerson.add(mine.length); outlines.add(f.shape[0]); angles.add(f.angle);
      whole.add(JSON.stringify([f.open, f.hard, f.best]));
    }
    const share = Object.values(open).map((n) => n / people.length);
    assert.equal(share.length, 10); assert.ok(Math.max(...share) - Math.min(...share) < 0.12, "no year is good for everyone");
    assert.ok(perPerson.has(0) && Math.max(...perPerson) >= 6, "some have no open year, some have many"); assert.ok(outlines.size >= 7 && angles.size >= 6);
    assert.ok(whole.size > people.length * 0.9);
  }
});
test("a forecast is steady for one person, joins up without gaps, and only claims what the grid shows", () => {
  for (const p of many(60, "indian")) {
    const c = chart(p), f = e.forecast(p, c, "2026-12-29"); assert.deepEqual(f, e.forecast(p, c, "2026-12-29"));
    assert.equal(f.years[0].year, 2027, "a year that is over is not forecast"); assert.ok(f.next.length && f.next.every((t) => t.on > "2026-12-29") && f.last.on <= "2026-12-29");
    const parts = f.years.flatMap((y) => y.parts); parts.forEach((x, i) => { if (i) assert.equal(x.from, e.addDays(parts[i - 1].to, 1)); });
    for (const x of parts) for (const n of x.arrives) assert.equal(c.indian.loShu.counts[n], 0);
  }
  assert.equal(e.forecast(many(1, "indian")[0], chart(many(1, "indian")[0]), "2026-05-02").years[0].year, 2026);
});
