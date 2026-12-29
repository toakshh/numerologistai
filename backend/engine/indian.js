// Indian numerology: Mulank, Bhagyank, Chaldean name number, Kua, Lo Shu grid
// and the number dasha. Where schools differ, the convention used is noted.

import { CHALDEAN, addDays, digitSum, nameParts, parseDate, reduce, toIso, weekday, working } from "./core.js";

/** Magic-square layout of the Lo Shu grid. */
export const LO_SHU = [[4, 9, 2], [3, 5, 7], [8, 1, 6]];

export const PLANES = [
  { id: "mind", name: "Mind", numbers: [4, 9, 2], line: "memory, planning and quick thinking" },
  { id: "heart", name: "Heart", numbers: [3, 5, 7], line: "feeling, faith and expression" },
  { id: "hands", name: "Hands", numbers: [8, 1, 6], line: "getting things built, earned and finished" },
  { id: "vision", name: "Vision", numbers: [4, 3, 8], line: "ideas that arrive with a plan attached" },
  { id: "will", name: "Will", numbers: [9, 5, 1], line: "staying power once you have decided" },
  { id: "action", name: "Action", numbers: [2, 7, 6], line: "moving first and working it out on the way" },
  { id: "fortune", name: "Fortune", numbers: [4, 5, 6], line: "effort that tends to be noticed and rewarded" },
  { id: "property", name: "Property", numbers: [2, 5, 8], line: "security, land and things that last" },
];

// Friendly / opposed numbers. Published tables disagree; this is the version
// most often taught alongside the Driver-Conductor method. Anything not listed
// is neutral. It is a convention, and the app presents it as one.
const FRIENDS = {
  1: [1, 2, 3, 5, 6, 9], 2: [1, 2, 3, 5], 3: [1, 2, 3, 5], 4: [1, 5, 6, 7], 5: [1, 2, 3, 5, 6],
  6: [1, 5, 6, 7], 7: [1, 3, 4, 5, 6], 8: [3, 5, 6, 7], 9: [1, 3, 5, 9],
};
const OPPOSED = {
  1: [8], 2: [4, 8, 9], 3: [6], 4: [2, 4, 8, 9], 5: [], 6: [3], 7: [], 8: [1, 2, 4, 8], 9: [2, 4],
};

/** How number `a` receives number `b`: "friend" | "neutral" | "opposed". */
export function relation(a, b) {
  if (FRIENDS[a]?.includes(b)) return "friend";
  if (OPPOSED[a]?.includes(b)) return "opposed";
  return "neutral";
}

export function chaldean(name) {
  const letters = nameParts(name).join("");
  const compound = [...letters].reduce((t, c) => t + CHALDEAN[c], 0);
  return { compound, value: reduce(compound) };
}

/** Kua needs a traditional male/female formula, so it is null otherwise. */
export function kua(year, gender) {
  const y = reduce(year);
  if (gender === "male") {
    const k = reduce(11 - y);
    return k === 5 ? 2 : k;
  }
  if (gender === "female") {
    const k = reduce(4 + y);
    return k === 5 ? 8 : k;
  }
  return null;
}

/**
 * Counts of each digit. Digits of DDMMYYYY without zeros, plus Mulank (only when
 * the day has two digits that reduce to something new), Bhagyank, and Kua when known.
 */
export function loShu({ d, m, y }, mulank, bhagyank, kuaNumber) {
  const birth = [...`${d}${m}${y}`].map(Number).filter(Boolean);
  const added = [];
  if (d > 9 && d % 10 !== 0) added.push(mulank);
  added.push(bhagyank);
  if (kuaNumber) added.push(kuaNumber);
  const counts = Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [n, 0]));
  for (const n of [...birth, ...added]) counts[n]++;
  const present = Object.keys(counts).map(Number).filter((n) => counts[n]);
  const missing = Object.keys(counts).map(Number).filter((n) => !counts[n]);
  const planes = PLANES.map((p) => {
    const have = p.numbers.filter((n) => counts[n]).length;
    return { ...p, state: have === 3 ? "complete" : have === 0 ? "empty" : "partial" };
  });
  return { counts, birth, added, present, missing, repeated: present.filter((n) => counts[n] > 1), planes };
}

const WEEKDAY_NUMBER = [1, 2, 9, 5, 3, 6, 8]; // Sunday..Saturday by ruling planet

function birthdayIn(dob, year) {
  const iso = toIso({ y: year, m: dob.m, d: dob.d });
  return parseDate(iso) ? iso : toIso({ y: year, m: 2, d: 28 });
}

/** Mahadasha: starts at birth on the Mulank, each number rules that many years. */
export function mahadasha(dobIso, onIso) {
  const dob = parseDate(dobIso);
  let number = reduce(dob.d);
  let year = dob.y;
  for (let guard = 0; guard < 60; guard++) {
    const from = birthdayIn(dob, year);
    const next = birthdayIn(dob, year + number);
    if (onIso < next) return { number, from, to: addDays(next, -1) };
    year += number;
    number = (number % 9) + 1;
  }
  return null;
}

/** Antardasha: birthday to birthday. Day + month + last two digits of year + weekday. */
export function antardasha(dobIso, onIso) {
  const dob = parseDate(dobIso);
  const on = parseDate(onIso);
  let year = on.y;
  if (birthdayIn(dob, year) > onIso) year--;
  const from = birthdayIn(dob, year);
  const wd = WEEKDAY_NUMBER[weekday(from)];
  const number = reduce(reduce(dob.d) + dob.m + (year % 100) + wd) || 9;
  return { number, from, to: addDays(birthdayIn(dob, year + 1), -1) };
}

export function indianChart({ fullName, callName, dob, gender }) {
  const p = parseDate(dob);
  const mulank = reduce(p.d);
  const total = digitSum(p.d) + digitSum(p.m) + digitSum(p.y);
  const bhagyank = reduce(total);
  const name = chaldean(fullName);
  const call = callName && nameParts(callName).length ? chaldean(callName) : null;
  const k = kua(p.y, gender);
  return {
    mulank: { value: mulank, how: working([...String(p.d)].map(Number)) },
    bhagyank: { value: bhagyank, compound: total, how: working([...`${p.d}${p.m}${p.y}`].map(Number)) },
    naamank: { ...name, how: letterWork(fullName) },
    callName: call && { ...call, name: callName.trim(), how: letterWork(callName) },
    kua: k ? { value: k, how: `${working([...String(p.y)].map(Number))}, ${gender === "male" ? `11 - ${reduce(p.y)}` : `4 + ${reduce(p.y)}`} \u2192 ${k}` } : null,
    pair: relation(mulank, bhagyank),
    nameFit: relation(mulank, name.value),
    loShu: loShu(p, mulank, bhagyank, k),
  };
}

export function letterWork(name) {
  const letters = [...nameParts(name).join("")];
  return working(letters.map((c) => CHALDEAN[c]), { labels: letters });
}
