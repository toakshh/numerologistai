// Western (Pythagorean) numerology.

import { KARMIC_DEBTS, PYTHAGOREAN, digitSum, isVowel, nameParts, parseDate, reduce, working } from "./core.js";

const m = (n) => reduce(n, true);

function fromParts(parts, pick) {
  const sums = parts.map((w) => [...w].reduce((t, c, i) => (pick(w, i) ? t + PYTHAGOREAN[c] : t), 0));
  const reduced = sums.filter(Boolean).map(m);
  const total = reduced.reduce((a, b) => a + b, 0);
  const raw = sums.reduce((a, b) => a + b, 0);
  return { value: m(total), total, raw, debt: [raw, total].find((x) => KARMIC_DEBTS.includes(x)) ?? null, reduced };
}

const m2 = { masters: true };

export function westernChart({ fullName, dob }) {
  const p = parseDate(dob);
  const parts = nameParts(fullName);
  const [cm, cd, cy] = [m(p.m), m(p.d), m(digitSum(p.y))];
  const total = cm + cd + cy;
  const lifePath = m(total);

  const expression = fromParts(parts, () => true);
  const soul = fromParts(parts, isVowel);
  const personality = fromParts(parts, (w, i) => !isVowel(w, i));
  const letters = parts.join("");
  const tally = Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [n, 0]));
  for (const c of letters) tally[PYTHAGOREAN[c]]++;
  const top = Math.max(...Object.values(tally));
  const lessons = Object.keys(tally).map(Number).filter((n) => !tally[n]);
  const maturityTotal = lifePath + expression.value;
  const initials = parts.map((w) => PYTHAGOREAN[w[0]]).reduce((a, b) => a + b, 0);
  const firstName = [...(parts[0] ?? "")].reduce((t, c) => t + PYTHAGOREAN[c], 0);

  return {
    lifePath: {
      value: lifePath,
      debt: KARMIC_DEBTS.includes(total) ? total : null,
      how: working([cm, cd, cy], m2),
    },
    expression: { value: expression.value, debt: expression.debt, how: working(expression.reduced, m2) },
    soulUrge: { value: soul.value, debt: soul.debt, how: working(soul.reduced, m2) },
    personality: { value: personality.value, debt: personality.debt, how: working(personality.reduced, m2) },
    birthday: { value: m(p.d), debt: KARMIC_DEBTS.includes(p.d) ? p.d : null, how: working([p.d], m2) },
    attitude: { value: m(p.m + p.d), how: working([p.m, p.d], m2) },
    maturity: { value: m(maturityTotal), how: working([lifePath, expression.value], m2) },
    balance: { value: reduce(initials), how: working(parts.map((w) => PYTHAGOREAN[w[0]]), { labels: parts.map((w) => w[0]) }) },
    hiddenPassion: { values: Object.keys(tally).map(Number).filter((n) => tally[n] === top), how: "The number that appears most often in your name" },
    karmicLessons: lessons,
    subconsciousSelf: { value: 9 - lessons.length, how: "How many of the nine numbers your name contains" },
    rationalThought: { value: m(firstName + p.d), how: "First name plus birth day" },
    bridge: { lifePathExpression: Math.abs(reduce(lifePath) - reduce(expression.value)), soulPersonality: Math.abs(reduce(soul.value) - reduce(personality.value)) },
    pinnacles: pinnacles(p, lifePath),
    lifeCycles: { early: cm, middle: cd, later: cy },
  };
}

/** Four long chapters. The first ends at 36 minus Life Path, then nine years each. */
function pinnacles(p, lifePath) {
  const [mo, d, y] = [reduce(p.m), reduce(p.d), reduce(p.y)];
  const p1 = m(mo + d), p2 = m(d + y), p3 = m(p1 + p2), p4 = m(mo + y);
  const c1 = Math.abs(mo - d), c2 = Math.abs(d - y);
  const ends = 36 - reduce(lifePath);
  const spans = [[0, ends], [ends + 1, ends + 9], [ends + 10, ends + 18], [ends + 19, null]];
  const challenges = [c1, c2, Math.abs(c1 - c2), Math.abs(mo - y)];
  return [p1, p2, p3, p4].map((value, i) => ({
    value, challenge: challenges[i], fromAge: spans[i][0], toAge: spans[i][1],
    fromYear: p.y + spans[i][0], toYear: spans[i][1] === null ? null : p.y + spans[i][1],
  }));
}

/** Essence: the letters of each name part running in turn, each for its value in years. */
export function essence(fullName, age) {
  const parts = nameParts(fullName);
  const letterAt = (word) => {
    const cycle = [...word].reduce((t, c) => t + PYTHAGOREAN[c], 0);
    let left = age % cycle;
    for (const c of word) {
      if (left < PYTHAGOREAN[c]) return c;
      left -= PYTHAGOREAN[c];
    }
    return word[0];
  };
  const picks = parts.length > 3 ? [parts[0], parts.slice(1, -1).join(""), parts.at(-1)] : parts;
  const letters = picks.filter(Boolean).map(letterAt);
  return { value: m(letters.reduce((t, c) => t + PYTHAGOREAN[c], 0)), letters };
}
