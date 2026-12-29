// "Is this number good for me?" Phones, houses, vehicles, names, dates, people.

import { cycles, CHALDEAN, WEEKDAYS, addDays, digitSum, nameParts, parseDate, reduce, say, weekday, working } from "./core.js";
import { chaldean, letterWork, relation } from "./indian.js";
import { compoundMeaning, LORE } from "./lore.js";

const SCORE = { friend: 2, neutral: 1, opposed: -1 };

function leads(chart) {
  return chart.tradition === "indian"
    ? [chart.indian.mulank.value, chart.indian.bhagyank.value]
    : [reduce(chart.western.lifePath.value), reduce(chart.western.expression.value)];
}

function fit(chart, value) {
  const [a, b] = leads(chart);
  const ra = relation(a, value), rb = relation(b, value);
  const score = SCORE[ra] * 2 + SCORE[rb];
  return { withFirst: ra, withSecond: rb, verdict: score >= 4 ? "supports" : score >= 2 ? "fine" : "rubs", score };
}

const KINDS = {
  mobile: { min: 6, max: 15 }, house: { min: 1, max: 12 }, vehicle: { min: 1, max: 14 }, account: { min: 1, max: 20 }, other: { min: 1, max: 20 },
};

/** Digits, plus letters by Chaldean value for plates and flats like "B-1204". */
export function checkNumber(chart, kind, raw) {
  const rule = KINDS[kind] ?? KINDS.other;
  const clean = String(raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!/\d/.test(clean) || clean.length < rule.min || clean.length > rule.max) return null;
  const digits = [...clean].filter((c) => /\d/.test(c)).map(Number);
  const compound = [...clean].reduce((t, c) => t + (/\d/.test(c) ? Number(c) : CHALDEAN[c]), 0);
  const value = reduce(compound) || 9;
  const counts = {};
  for (const d of digits) counts[d] = (counts[d] ?? 0) + 1;
  const missing = chart.indian.loShu.missing;
  return {
    kind, compound, value, planet: LORE[value].planet, ...fit(chart, value),
    repeats: Object.entries(counts).filter(([, n]) => n >= 3).map(([d, n]) => ({ digit: Number(d), times: n })),
    zeros: counts[0] ?? 0,
    fills: missing.filter((n) => counts[n]),
    how: working([...clean].map((c) => (/\d/.test(c) ? Number(c) : CHALDEAN[c])), { labels: [...clean].map((c) => (/\d/.test(c) ? "" : c)) }),
  };
}

export function checkName(chart, name) {
  if (!nameParts(name).length) return null;
  const { compound, value } = chaldean(name);
  const c = compoundMeaning(compound);
  return { name: name.trim(), compound, value, planet: LORE[value].planet, ...fit(chart, value), tone: c?.tone ?? "mixed", meaning: c?.meaning ?? LORE[value].word.toLowerCase(), how: letterWork(name) };
}

// Which numbers each purpose traditionally favours.
export const PURPOSES = {
  marriage: [2, 3, 6, 9], business: [1, 3, 5, 6], travel: [3, 5], property: [4, 6, 8, 1], interview: [1, 3, 5, 8], purchase: [5, 6, 8], study: [3, 5, 7], other: [1, 3, 5, 6],
};

export function checkDate(chart, person, iso, purpose = "other") {
  const p = parseDate(iso);
  if (!p) return null;
  const favoured = PURPOSES[purpose] ?? PURPOSES.other;
  const day = reduce(p.d);
  const whole = reduce(digitSum(p.d) + digitSum(p.m) + digitSum(p.y));
  const personal = cycles(person.dob, iso).day;
  const f = fit(chart, day);
  const g = fit(chart, whole);
  const reasons = [];
  let score = f.score + g.score / 2;
  if (favoured.includes(day)) { score += 2; reasons.push(say("The date itself is a {n}, liked for this.", { n: day })); }
  if (favoured.includes(personal)) { score += 2; reasons.push(say("For you personally, it is a {n} day.", { n: personal })); }
  if (f.verdict === "supports") reasons.push(say("{n} is friendly to your numbers.", { n: day }));
  if (f.verdict === "rubs") reasons.push(say("{n} works against your numbers.", { n: day }));
  if (g.verdict === "rubs") reasons.push(say("The full date adds to {n}, which you don't get on with.", { n: whole }));
  return { date: iso, weekday: WEEKDAYS[weekday(iso)], dayNumber: day, dateNumber: whole, personalDay: personal, score, verdict: score >= 8 ? "supports" : score >= 4 ? "fine" : "rubs", reasons };
}

export function bestDates(chart, person, fromIso, days = 60, purpose = "other", limit = 5) {
  return Array.from({ length: Math.min(Math.max(days, 1), 366) }, (_, i) => checkDate(chart, person, addDays(fromIso, i), purpose))
    .sort((a, b) => b.score - a.score || (a.date < b.date ? -1 : 1)).slice(0, limit).sort((a, b) => (a.date < b.date ? -1 : 1));
}

const REL_POINTS = { friend: 2, neutral: 1, opposed: 0 };

/** Two people. Reported in words and reasons, with a 0-10 score used only for ordering. */
export function compatibility(a, b) {
  const [a1, a2] = leads(a), [b1, b2] = leads(b);
  const both = (x, y) => REL_POINTS[relation(x, y)] + REL_POINTS[relation(y, x)];
  const daily = both(a1, b1), road = both(a2, b2), cross = both(a1, b2) + both(a2, b1);
  const score = Math.round(((daily * 2 + road * 1.5 + cross * 0.75) / 20) * 10);
  const shared = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  return {
    score,
    verdict: score >= 7 ? "easy" : score >= 5 ? "workable" : "takes effort",
    daily: daily >= 3 ? "flows" : daily === 2 ? "even" : "friction",
    road: road >= 3 ? "same direction" : road === 2 ? "parallel" : "different directions",
    pairs: { nature: [a1, b1], road: [a2, b2] },
    youBring: shared.filter((n) => a.indian.loShu.counts[n] && !b.indian.loShu.counts[n]),
    theyBring: shared.filter((n) => b.indian.loShu.counts[n] && !a.indian.loShu.counts[n]),
    bothMissing: shared.filter((n) => !a.indian.loShu.counts[n] && !b.indian.loShu.counts[n]),
  };
}
