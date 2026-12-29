// The one entry point. Everything shown or spoken as a number comes from here.

import { WEEKDAYS, addDays, ageOn, cycles, hasLatinLetters, parseDate, reduce, weekday } from "./core.js";
import { antardasha, indianChart, mahadasha, relation } from "./indian.js";
import { essence, westernChart } from "./western.js";
import { LORE, PERIOD } from "./lore.js";

export * from "./core.js";
export { relation, LO_SHU, PLANES, chaldean } from "./indian.js";
export { LORE, PERIOD, NUMBER_INFO, KARMIC, compoundMeaning } from "./lore.js";
export { LIMITS } from "./limits.js";
export { PHOTO_KINDS, disguised, kindOf } from "./filetype.js";
export { HAND_SIDE, findHand, scaleHand } from "./hand.js";
export { PALM_FIELDS, PALM_TEXT, TRAITS, comparePalm, matchedTimes } from "./palm.js";
export { AREAS, FORECAST_VERSION, THEME, VISIT, forecast, yearsAhead } from "./forecast.js";
export { checkNumber, checkName, checkDate, bestDates, compatibility, PURPOSES } from "./checks.js";

export const TRADITIONS = ["indian", "western"];

/** person: { fullName, callName?, dob, gender?, tradition } */
export function buildChart(person, onIso) {
  if (!parseDate(person?.dob)) throw new Error("dob is invalid");
  if (!hasLatinLetters(person.fullName)) throw new Error("fullName needs Latin letters");
  const age = ageOn(person.dob, onIso);
  const indian = indianChart(person);
  const western = westernChart(person);
  const pinnacle = western.pinnacles.find((p) => age >= p.fromAge && (p.toAge === null || age <= p.toAge)) ?? western.pinnacles[0];
  const tradition = person.tradition === "western" ? "western" : "indian";
  const lead = tradition === "indian"
    ? [{ key: "mulank", ...indian.mulank }, { key: "bhagyank", ...indian.bhagyank }]
    : [{ key: "lifePath", ...western.lifePath }, { key: "soulUrge", ...western.soulUrge }];
  return {
    tradition, on: onIso, age, lead, indian, western,
    now: {
      ...cycles(person.dob, onIso),
      mahadasha: mahadasha(person.dob, onIso),
      antardasha: antardasha(person.dob, onIso),
      pinnacle,
      essence: essence(person.fullName, Math.max(age, 0)),
    },
    lucky: lucky(indian, western, tradition),
  };
}

function lucky(indian, western, tradition) {
  const key = tradition === "indian" ? indian.mulank.value : reduce(western.lifePath.value);
  const second = tradition === "indian" ? indian.bhagyank.value : reduce(western.expression.value);
  const l = LORE[key];
  const friends = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((n) => relation(key, n) === "friend" && relation(second, n) !== "opposed");
  return {
    from: key, numbers: [...new Set([key, ...friends])].slice(0, 4),
    avoidNumbers: [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((n) => relation(key, n) === "opposed"),
    colours: l.colours, avoidColour: l.avoid, day: l.day, dates: l.dates, gem: l.gem, altGem: l.altGem, metal: l.metal, direction: l.direction, element: l.element,
  };
}

/** What the Today screen shows. Stable for a given person and date. */
export function dayReading(person, onIso) {
  const c = cycles(person.dob, onIso);
  const t = parseDate(onIso);
  const day = PERIOD[c.day];
  const pick = (list, salt = 0) => list[(t.d + t.m * 3 + salt) % list.length];
  const birthday = parseDate(person.dob);
  return {
    date: onIso, weekday: WEEKDAYS[weekday(onIso)], ...c,
    word: day.word, line: pick(day.days), lean: pick(day.lean, c.month), ease: pick(day.ease, c.month),
    monthLine: PERIOD[c.month].month, yearLine: PERIOD[c.year].year,
    isBirthday: birthday.d === t.d && birthday.m === t.m,
  };
}

export const weekAround = (iso) => Array.from({ length: 7 }, (_, i) => addDays(iso, i - 2));

export { firstWords, greeting, P, catalog } from "./phrases.js";
