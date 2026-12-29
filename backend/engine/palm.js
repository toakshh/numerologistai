// Palm reading, and where it agrees with the numbers.
//
// The AI only reports what is visible in the photos, choosing from the lists
// below, and it is never told the person's numbers. Everything else happens
// here, by fixed rules: what each line means in the tradition, what the numbers
// say about the same trait, and whether the two agree. So a match is a real
// agreement between two separate readings, never something written to please.

import { reduce } from "./core.js";

/** What can be seen in one hand. "unsure" is always allowed, and is not counted. */
export const PALM_FIELDS = {
  shape: ["earth", "air", "fire", "water"], heart: ["curved", "straight"], heartEnds: ["index", "between", "middle"], head: ["straight", "sloping"], headLength: ["short", "medium", "long"],
  start: ["joined", "apart"], life: ["wide", "medium", "close"], fate: ["clear", "faint", "broken", "absent"], sun: ["clear", "faint", "absent"], thumb: ["wide", "medium", "close"],
};

/** The name of each feature, and what the tradition says about it.
 * @type {Record<string, Record<string, string[]>>} */
export const PALM_TEXT = {
  shape: {
    earth: ["Square palm, short fingers", "The practical hand. You trust what you can hold and test."], air: ["Square palm, long fingers", "The thinking hand. You need to understand a thing before you can enjoy it."],
    fire: ["Long palm, short fingers", "The quick hand. You start on instinct and tidy up later."], water: ["Long palm, long fingers", "The feeling hand. You pick up a mood before anyone names it."],
  },
  heart: { curved: ["Curved heart line", "What you feel tends to show, whether you planned it or not."], straight: ["Straight heart line", "You think about what you feel before you say it."] },
  heartEnds: { index: ["Heart line reaches under the index finger", "You hope for a lot from the people you love, and you give a lot back."], between: ["Heart line ends between the first two fingers", "You can be warm and sensible in the same sentence."], middle: ["Heart line ends under the middle finger", "You keep a part of yourself back until someone has earned it."] },
  head: { straight: ["Straight head line", "You like facts in order, and you notice when they aren't."], sloping: ["Sloping head line", "Your mind wanders to good places. Ideas come to you sideways."] },
  headLength: { short: ["Short head line", "You decide quickly and don't enjoy going round in circles."], medium: ["Head line of middle length", "You think a thing through, then let it go."], long: ["Long head line", "You turn a question over from every side, sometimes once too often."] },
  start: { joined: ["Head and life lines start together", "You look before you leap, and you listen to family longer than you admit."], apart: ["Head and life lines start apart", "You were making your own decisions early."] },
  life: { wide: ["Life line sweeps wide", "You have room for people, and they feel it."], medium: ["Life line follows a middle path", "You balance your own needs with everyone else's."], close: ["Life line stays close to the thumb", "You guard your time and your space, with reason."] },
  fate: { clear: ["Clear fate line", "You do better with one direction you believe in than with five options."], faint: ["Faint fate line", "Your direction gets clearer as you go. It was never handed to you."], broken: ["Fate line starts again", "Your path changes course, and each change is a real beginning."], absent: ["No fate line", "You make the road by walking it. Plans made by others never quite fit."] },
  sun: { clear: ["Clear sun line", "What you make or say gets noticed, even when you don't push it."], faint: ["Faint sun line", "Recognition comes, usually after you've stopped waiting for it."], absent: ["No sun line", "You'd rather the work was good than that people clapped."] },
  thumb: { wide: ["Thumb opens wide", "You're generous and hard to push around."], medium: ["Thumb opens halfway", "You bend for people you trust, and only for them."], close: ["Thumb held close", "You're careful with money, promises and trust."] },
};

/** Ten traits both traditions speak about. `area` links a trait to a part of life in the forecast.
 * @type {Record<string, { name: string, says: string, area: string | null, against?: string, palm: Record<string, Record<string, number>>, numbers: Record<number, number> }>} */
export const TRAITS = {
  own: { name: "Your own way", says: "You trust your own judgement first, and you work best when the decision is yours.", area: "work", palm: { start: { apart: 3 }, thumb: { wide: 1.5 }, shape: { fire: 1 } }, numbers: { 1: 2, 9: 1, 5: 1 } },
  open: { name: "Open-hearted", says: "You give your feelings generously, and one close bond matters more to you than a wide circle.", area: "love", against: "private", palm: { heart: { curved: 2 }, heartEnds: { index: 2 }, shape: { water: 1 } }, numbers: { 2: 2, 6: 2 } },
  private: { name: "Private", says: "You feel more than you show, and people have to earn the full story.", area: null, against: "open", palm: { heart: { straight: 2 }, heartEnds: { middle: 2 }, life: { close: 1 } }, numbers: { 7: 2, 8: 1.5, 4: 1.5 } },
  clear: { name: "Clear-headed", says: "You take things apart before you trust them.", area: "study", against: "dreamer", palm: { head: { straight: 2 }, headLength: { long: 1.5 }, shape: { air: 1.5 } }, numbers: { 4: 2, 7: 2, 5: 1 } },
  dreamer: { name: "Imaginative", says: "Ideas and pictures reach you before the facts do.", area: null, against: "clear", palm: { head: { sloping: 3 }, shape: { water: 1.5 } }, numbers: { 3: 2, 2: 1.5, 7: 1 } },
  mover: { name: "Made for change", says: "You do your best when the path can still move.", area: "change", against: "steady", palm: { fate: { broken: 3, absent: 2 }, shape: { fire: 1 }, headLength: { short: 1 } }, numbers: { 5: 2, 9: 1, 1: 0.5 } },
  steady: { name: "Steady", says: "You get there by staying with things after others have left.", area: "work", against: "mover", palm: { fate: { clear: 3 }, shape: { earth: 1.5 }, start: { joined: 0.5 } }, numbers: { 8: 2, 4: 2, 6: 1 } },
  heard: { name: "Meant to be heard", says: "People notice what you make or say, even when you don't push it.", area: "work", palm: { sun: { clear: 3 }, shape: { fire: 0.5 }, headLength: { long: 0.5 } }, numbers: { 3: 2, 1: 1.5, 5: 1 } },
  keeper: { name: "A keeper of people", says: "You look after your own, and the place around you shows it.", area: "home", palm: { life: { wide: 2 }, thumb: { wide: 1 }, heart: { curved: 1 } }, numbers: { 6: 2, 2: 1.5, 9: 1 } },
  careful: { name: "Careful with money", says: "You have a practical sense of what things cost, and what they're worth.", area: "money", palm: { thumb: { close: 2 }, shape: { earth: 1.5 }, head: { straight: 0.5 } }, numbers: { 8: 2, 4: 1.5, 6: 0.5 } },
};
const STRONG = 3;

/** What each of someone's numbers weighs when a trait is judged. */
function numbersOf(chart) {
  const { indian: i, western: w } = chart;
  const list = chart.tradition === "indian"
    ? [["mulank", i.mulank.value, 1.5], ["bhagyank", i.bhagyank.value, 1], ["naamank", i.naamank.value, 0.5]]
    : [["lifePath", reduce(w.lifePath.value), 1.5], ["expression", reduce(w.expression.value), 1], ["soulUrge", reduce(w.soulUrge.value), 0.5]];
  return list.map(([key, value, weight]) => ({ key, value, weight }));
}

/**
 * Sets one palm reading beside one chart.
 * The hand they write with counts in full, the other at half. By tradition the
 * first shows what someone has made of themselves, and the other what they began with.
 */
export function comparePalm(chart, palm) {
  if (!palm?.hands) return null;
  const main = palm.hands[palm.writes], other = palm.hands[palm.writes === "left" ? "right" : "left"], numbers = numbersOf(chart);
  const rows = Object.entries(TRAITS).map(([id, t]) => {
    const seen = [];
    let hand = 0;
    for (const [field, points] of Object.entries(t.palm)) for (const [h, share] of [[main, 1], [other, 0.5]]) {
      const v = h?.[field];
      if (points[v]) { hand += points[v] * share; if (!seen.some((s) => s.field === field && s.value === v)) seen.push({ field, value: v, points: points[v] }); }
    }
    const from = numbers.filter((n) => t.numbers[n.value]).map((n) => ({ ...n, points: t.numbers[n.value] * n.weight })).sort((a, b) => b.points - a.points);
    return { id, area: t.area, against: t.against ?? null, hand, count: from.reduce((s, n) => s + n.points, 0), seen: seen.sort((a, b) => b.points - a.points).slice(0, 2), from: from.slice(0, 2) };
  });
  const inHand = (r) => r.hand >= STRONG, inNumbers = (r) => r.count >= STRONG, at = (id) => rows.find((r) => r.id === id);
  const matched = rows.filter((r) => inHand(r) && inNumbers(r)).sort((a, b) => b.hand + b.count - a.hand - a.count);
  const differ = rows.filter((r) => inHand(r) && !inNumbers(r) && r.against && inNumbers(at(r.against)) && !inHand(at(r.against))).map((r) => ({ ...r, other: at(r.against) }));
  const palmOnly = rows.filter((r) => inHand(r) && !inNumbers(r) && !differ.some((d) => d.id === r.id));
  return { matched, differ, palmOnly };
}

/** The best stretch for each part of life that a matched trait supports. Needs a forecast. */
export function matchedTimes(compared, forecast) {
  const out = [];
  for (const r of compared?.matched ?? []) if (r.area && forecast.best[r.area] && !out.some((o) => o.area === r.area)) out.push({ trait: r.id, area: r.area, from: forecast.best[r.area].from, to: forecast.best[r.area].to });
  return out;
}

export const palmLines = () => [...Object.values(PALM_TEXT).flatMap((f) => Object.values(f).flat()), ...Object.values(TRAITS).flatMap((t) => [t.name, t.says])];
