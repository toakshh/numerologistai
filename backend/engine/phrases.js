// Whole sentences built from the authored meanings. Each function returns a
// complete English sentence, so it can be translated as one, never in pieces.

import { fill, reduce, say } from "./core.js";
import { VISIT } from "./forecast.js";
import { palmLines } from "./palm.js";
import { relation } from "./indian.js";
import { KARMIC, LORE, NUMBER_INFO, PERIOD, compoundMeaning } from "./lore.js";

const cap = (s) => s[0].toUpperCase() + s.slice(1);
const they = (s) => s.replace(/\bYou\b/g, "They").replace(/\byou\b/g, "they").replace(/\byours\b/g, "theirs").replace(/\bYour\b/g, "Their").replace(/\byour\b/g, "their").replace(/\byourself\b/g, "themselves");
const the = (planet) => (["Sun", "Moon"].includes(planet) ? `the ${planet}` : planet);

export const P = {
  wants: (n) => `Something in you wants to ${LORE[n].pull}.`,
  theyWant: (n) => `Something in them wants to ${they(LORE[n].pull)}.`,
  asks: (n) => `It keeps asking you to ${LORE[n].ask}.`,
  seen: (n) => `People probably find you ${LORE[n].seen}.`,
  catch: (n) => `There is a catch that comes with a double ${n}: ${LORE[n].shadow}.`,
  theirGift: (n) => `Their gift is ${they(LORE[n].gift)}.`,
  gift: (n) => `${cap(LORE[n].gift)}.`, shadow: (n) => `${cap(LORE[n].shadow)}.`, work: (n) => `${cap(LORE[n].work)}.`, money: (n) => `${cap(LORE[n].money)}.`, love: (n) => `${cap(LORE[n].love)}.`,
  missing: (n) => `Missing. You learn this one on purpose: to ${LORE[n].pull}.`,
  loud: (n) => `Loud in you. Watch for ${LORE[n].shadow}.`,
  present: (n) => `Present. It lends you ${LORE[n].gift.split(".")[0]}.`,
  ruled: (n) => `Ruled by ${the(LORE[n].planet)}.`,
  belongs: (n) => `Each number belongs to a planet. ${n} belongs to ${the(LORE[n].planet)}.`,
  visit: (n, hard) => VISIT[n][hard ? 1 : 0], theirVisit: (n, hard) => they(VISIT[n][hard ? 1 : 0]),
  karmic: (d) => `${cap(KARMIC[d])}.`,
  compound: (c) => { const m = compoundMeaning(c); return m ? `${cap(m.meaning)}.` : null; },
};
export const TIE = {
  same: "Both your {a} and your {b} are {n}. What you want and what life asks of you are the same thing, so there is nobody inside you to slow you down.",
  opposed: "{x} and {y} don't sit easily together. I'd expect you to feel that as two voices, one saying go and the other saying not like this.",
  friend: "{x} and {y} are friendly numbers, so when you stop doubting yourself the two pull together.",
  neutral: "{x} and {y} leave each other alone, which usually means you have learned to switch between them.",
};
const THEIR_TIE = {
  same: "Both their {a} and their {b} are {n}. What they want and what life asks of them are the same thing.",
  opposed: "{x} and {y} don't sit easily together. Expect two voices in them, one saying go and the other saying not like this.",
  friend: "{x} and {y} are friendly numbers, so on a good day the two pull together.",
  neutral: "{x} and {y} leave each other alone, so they have probably learned to switch between them.",
};
const FOCUS = {
  Work: "You said work is on your mind. What's happening there?",
  Money: "You said money is on your mind. Is it coming in too slowly, or leaving too fast?",
  Love: "You said love is on your mind. Is there someone, or is that the question?",
  Family: "You said family is on your mind. Who are you thinking about?",
  Studies: "You said studies are on your mind. What are you working towards?",
  Health: "You said your health is on your mind. How have you been sleeping?",
};
const NUMBER_IS = "Your {label} is {n}.";
const LOOKING = "{name}. I've been looking at your numbers.";
const SO_THIS = "So this is {name}. Their {label} is {n}.";
const ANYTHING = "What's been on your mind lately?", ABOUT_THEM = "What would you like to understand about them?";

/** The first things there are to say about someone, as lines ready to translate. */
export function firstWords(person, chart) {
  const [a, b] = chart.lead;
  const call = (person.callName || person.fullName).trim().split(/\s+/)[0];
  const labels = [NUMBER_INFO[a.key].label, NUMBER_INFO[b.key].label];
  const kind = a.value === b.value ? "same" : relation(reduce(a.value), reduce(b.value));
  const blanks = { a: labels[0], b: labels[1], n: a.value, x: a.value, y: b.value };
  return {
    call,
    nature: [say(NUMBER_IS, { label: labels[0], n: a.value }), P.wants(a.value)],
    road: kind === "same" ? [P.catch(a.value)] : [say(NUMBER_IS, { label: labels[1], n: b.value }), P.asks(b.value)],
    tie: say((person.isSelf === false ? THEIR_TIE : TIE)[kind], blanks),
  };
}

/** Anka's opening message. The app shows it and the server stores the same text. `t` translates. */
export function greeting(person, chart, t = fill) {
  const w = firstWords(person, chart);
  const [a] = chart.lead;
  const line = (list) => list.map((x) => t(x)).join(" ");
  if (person.isSelf === false) return [line([say(SO_THIS, { name: w.call, label: NUMBER_INFO[a.key].label, n: a.value }), P.theyWant(a.value)]), t(P.theirGift(a.value)), t(ABOUT_THEM)].join("\n\n");
  return [t(say(LOOKING, { name: w.call })), line([...w.nature, ...w.road]), t(w.tie), t(FOCUS[person.focus] ?? ANYTHING)].join("\n\n");
}

/** Every sentence above, for translation. */
export function catalog() {
  const all = [...palmLines(), NUMBER_IS, LOOKING, SO_THIS, ANYTHING, ABOUT_THEM, ...Object.values(TIE), ...Object.values(THEIR_TIE), ...Object.values(FOCUS),
    "The date itself is a {n}, liked for this.", "For you personally, it is a {n} day.", "{n} is friendly to your numbers.", "{n} works against your numbers.", "The full date adds to {n}, which you don't get on with."];
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 22, 33]) {
    const l = LORE[n];
    all.push(l.word, P.wants(n), P.theyWant(n), P.asks(n), P.catch(n), P.theirGift(n), P.gift(n), P.shadow(n), P.work(n), P.money(n), P.love(n));
    if (n < 10) {
      all.push(P.missing(n), P.loud(n), P.present(n), P.ruled(n), P.belongs(n), P.visit(n), P.visit(n, true), P.theirVisit(n), P.theirVisit(n, true), l.planet, l.westPlanet, l.day, l.direction, cap(l.colours[0]), l.colours[0]);
      const p = PERIOD[n];
      all.push(p.word, p.year, p.month, ...p.days, ...p.lean, ...p.ease);
    }
  }
  for (const i of Object.values(NUMBER_INFO)) all.push(i.label, i.about, ...(i.also ? [i.also] : []));
  for (const d of Object.keys(KARMIC)) all.push(P.karmic(d));
  for (let c = 10; c <= 52; c++) all.push(P.compound(c));
  return [...new Set(all.filter(Boolean))];
}
