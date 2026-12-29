// What the coming years look like for one person.
//
// A year is not one block. The Personal Year runs January to December, while the
// Antardasha (Indian) and the Essence (Western) change on the birthday, so each
// year is read in two parts with their own dates. Each part is scored against the
// person's own numbers and birth grid, on one fixed scale for everybody. Some
// people therefore get a run of open years and others hardly any, which is the
// point: grading each person against themselves gives everyone the same decade.

import { addDays, ageOn, cycles, formatDate, parseDate, reduce, toIso } from "./core.js";
import { PLANES, antardasha, mahadasha, relation } from "./indian.js";
import { essence } from "./western.js";

/** Change when the method changes, so saved replies from the old one are not reused. */
export const FORECAST_VERSION = "2";

const PULL = { friend: 1, neutral: 0, opposed: -1 };
const FAMILY = [[1, 5, 7], [2, 4, 8], [3, 6, 9]]; // the Western concords
const kin = (a, b) => (FAMILY.some((f) => f.includes(a) && f.includes(b)) ? 1 : 0);

/** What a number brings when it is welcome, and when it is not. */
export const VISIT = {
  1: ["Something gets your name on it: a role, a project, a decision that is yours alone.", "You and someone with authority want to steer the same thing."],
  2: ["One person matters more than any plan: a partner, or someone you learn to rely on.", "Other people's moods cost you time, and one promise needs saying out loud."],
  3: ["You're asked to teach, explain or present, and useful people are in the room.", "You say yes to too many people, and your own work waits."],
  4: ["Something slow gets built: a system, a property matter, papers that finally hold.", "Paperwork, repairs and delays take the hours you had meant for something else."],
  5: ["An offer, a move or a deal comes through someone you already talk to.", "You get restless, and leaving looks easier than it is."],
  6: ["Home takes the best of you: a commitment, a house, someone to look after.", "Family asks for more than you have, and nobody notices until you say so."],
  7: ["You learn something difficult, mostly alone, and it changes what you'll put up with.", "You pull back, and people fill the silence with their own story."],
  8: ["Money or rank gets settled, after a negotiation you'd rather skip.", "An old bill arrives: a debt, a duty, or tiredness you had put off."],
  9: ["A long chapter closes, and you're the one who closes it.", "A quarrel looks worth winning, and costs more than it returns."],
};

/** The same, as bare themes. Anka turns these into something from the person's own life. */
export const THEME = {
  1: ["being first, own name, authority, independence", "ego, clashes over control, isolation"], 2: ["partnership, trust, cooperation, mothering", "dependence, moodiness, indecision, things left unsaid"],
  3: ["teaching, speaking, advice, reputation, children", "overcommitment, preaching, scattered effort"], 4: ["systems, building, legal papers, unusual solutions", "delay, obstruction, repairs, sudden disruption"],
  5: ["trade, messages, travel, negotiation, younger people", "restlessness, impulsive exits, too many options"], 6: ["marriage, home, beauty, comfort, hosting", "overgiving, family demands, spending on comfort"],
  7: ["research, solitude, insight, letting go of illusions", "withdrawal, doubt, misunderstanding through silence"], 8: ["earned money, rank, long effort paid, responsibility", "debt, exhaustion, duty, slow pressure from above"],
  9: ["completion, courage, helping others, closing a chapter", "anger, conflict, haste, leaving badly"],
};

export const AREAS = ["work", "money", "love", "home", "study", "change", "endings"];
const LEANS = {
  1: { work: 3, change: 2, money: 1 }, 2: { love: 3, home: 1 }, 3: { study: 2, work: 2, love: 1 }, 4: { home: 3, work: 1 }, 5: { change: 3, money: 2 },
  6: { love: 2, home: 3 }, 7: { study: 3, endings: 1 }, 8: { money: 3, work: 3 }, 9: { endings: 3, change: 1 },
};

const birthdayIn = (b, y) => { const iso = toIso({ y, m: b.m, d: b.d }); return parseDate(iso) ? iso : toIso({ y, m: 2, d: 28 }); };
const daysIn = (s) => Math.round((Date.parse(s.to) - Date.parse(s.from)) / 864e5) + 1;

/** One stretch of time during which none of this person's numbers change. */
function read(person, chart, from, to) {
  const year = Number(from.slice(0, 4)), py = cycles(person.dob, from).year, why = [], against = [];
  const good = (n, text) => { if (n > 0) why.push([n, text]); else if (n < 0) against.push([-n, text]); return n; };
  /** @type {{ mahadasha?: number, antardasha?: number, closed?: string[], arrives?: number[], pinnacle?: number, essence?: number }} */
  let extra = {};
  let score = 0, visitor, layers;
  if (chart.tradition === "indian") {
    const { mulank: { value: M }, bhagyank: { value: B }, loShu } = chart.indian;
    const maha = mahadasha(person.dob, from).number, antar = antardasha(person.dob, from).number;
    const meet = (n, a, b, name) => { const x = PULL[relation(M, n)] * a + PULL[relation(B, n)] * b; const kind = x > 0 ? "friend" : "opposed", who = [relation(M, n) === kind && `Mulank ${M}`, relation(B, n) === kind && `Bhagyank ${B}`].filter(Boolean).join(" and "); return good(x, `${name} ${n} ${x > 0 ? "suits" : "works against"} ${who}`); };
    score += meet(antar, 2, 1, "Antardasha") + meet(maha, 1, 0.5, "Mahadasha") + meet(py, 1, 0.5, "Personal Year");
    const here = [maha, antar, py];
    const closed = PLANES.filter((p) => p.numbers.some((n) => !loShu.counts[n]) && p.numbers.every((n) => loShu.counts[n] || here.includes(n)));
    for (const p of closed.slice(0, 2)) score += good(1, `${p.numbers.filter((n) => !loShu.counts[n]).join(" and ")}, missing from the birth grid, arrives and completes the ${p.name} line`);
    for (const n of new Set([antar, py])) if (loShu.counts[n] >= 3) score += good(-1.5, `${n} is already heavy in the birth grid and arrives again`);
    if (antar === maha) score += good(-0.5, `Mahadasha and Antardasha are both ${antar}, so its themes come on strong`);
    visitor = antar; layers = [[antar, 3], [py, 2], [maha, 1]]; extra = { mahadasha: maha, antardasha: antar, closed: closed.map((p) => p.id), arrives: [...new Set(closed.flatMap((p) => p.numbers.filter((n) => !loShu.counts[n])))] };
  } else {
    const w = chart.western, L = reduce(w.lifePath.value), X = reduce(w.expression.value), age = Math.max(ageOn(person.dob, from), 0);
    const ess = reduce(essence(person.fullName, age).value), pin = w.pinnacles.find((p) => p.toAge === null || age <= p.toAge), pv = reduce(pin.value);
    score += good(kin(L, py) * 2, `Personal Year ${py} is in the same family as Life Path ${w.lifePath.value}`) + good(kin(X, py), `Personal Year ${py} suits Expression ${w.expression.value}`);
    score += good(kin(L, ess) * 1.5, `Essence ${ess} is in the same family as Life Path ${w.lifePath.value}`) + good(kin(L, pv), `Pinnacle ${pin.value} supports the Life Path`);
    if (w.hiddenPassion.values.includes(py)) score += good(1, `the year brings ${py}, their Hidden Passion`);
    if (ess === py) score += good(-1.5, `Essence and Personal Year are both ${py}, which doubles the pressure`);
    if (pin.challenge && py === pin.challenge) score += good(-2, `the year presses on Challenge ${pin.challenge}`);
    if (w.karmicLessons.includes(py)) score += good(-1.5, `${py} is a Karmic Lesson, so it has to be learned rather than leaned on`);
    if (w.karmicLessons.includes(ess)) score += good(-1, `Essence ${ess} is a Karmic Lesson`);
    visitor = ess; layers = [[py, 3], [ess, 2], [pv, 1]]; extra = { pinnacle: pin.value, essence: ess };
  }
  const area = Object.fromEntries(AREAS.map((a) => [a, layers.reduce((t, [n, w]) => t + w * (LEANS[n][a] ?? 0), 0)]));
  const top = (list) => list.sort((a, b) => b[0] - a[0]).map(([, t]) => t);
  return { from, to, year, personalYear: py, visitor, score, area, why: top(why), against: top(against), ...extra };
}

// Fixed marks, from 6,000 birth dates: about a quarter of all stretches fall on each side.
const MARKS = { indian: { open: 4.5, slow: 0.5 }, western: { open: 2.5, slow: 0 } };
const toneOf = (score, tradition) => (score >= MARKS[tradition].open ? "open" : score <= MARKS[tradition].slow ? "slow" : "steady");

function stretchesOf(person, chart, fromIso, toIsoDate) {
  const b = parseDate(person.dob), out = [];
  for (let from = fromIso; from <= toIsoDate;) {
    const y = Number(from.slice(0, 4)), birthday = birthdayIn(b, y);
    const end = from < birthday ? addDays(birthday, -1) : `${y}-12-31`;
    const to = end < toIsoDate ? end : toIsoDate, r = read(person, chart, from, to);
    out.push({ ...r, tone: toneOf(r.score, chart.tradition) });
    from = addDays(to, 1);
  }
  return out;
}

/** Neighbouring stretches of one kind, joined into windows, strongest first. */
function runs(parts, tone) {
  const out = [];
  for (const p of parts) {
    if (p.tone !== tone) continue;
    const last = out.at(-1);
    if (last && addDays(last.to, 1) === p.from) { last.to = p.to; last.parts.push(p); } else out.push({ from: p.from, to: p.to, parts: [p] });
  }
  const weight = (r) => r.parts.reduce((t, p) => t + (tone === "open" ? p.score : 2 - p.score) * daysIn(p), 0) / Math.sqrt(daysIn(r));
  return out.filter((r) => daysIn(r) > 45).sort((a, b) => weight(b) - weight(a)).map(({ parts: ps, ...r }) => {
    const lead = [...ps].sort((a, b) => (tone === "open" ? b.score - a.score : a.score - b.score))[0];
    return { ...r, peak: ps.length > 1 ? { from: lead.from, to: lead.to } : null, reasons: (tone === "open" ? lead.why : lead.against).slice(0, 3), visitor: lead.visitor, area: strongest(lead) };
  });
}
const USUAL = { work: 6, money: 4, love: 4, home: 4.5, study: 3.5, change: 4, endings: 3 };
const strongest = (p) => AREAS.reduce((a, b) => (p.area[b] - USUAL[b] > p.area[a] - USUAL[a] ? b : a));

/** Changes of chapter: the Mahadasha in the Indian tradition, the Pinnacle in the Western one. */
function turns(person, chart) {
  const b = parseDate(person.dob), out = [];
  if (chart.tradition === "indian") for (let at = person.dob, i = 0; i < 40; i++) {
    const m = mahadasha(person.dob, at); if (!m) break;
    if (i) out.push({ on: m.from, before: out.at(-1)?.after ?? chart.indian.mulank.value, after: m.number, until: m.to, name: "Mahadasha" });
    at = addDays(m.to, 1);
  }
  else chart.western.pinnacles.forEach((p, i, all) => { if (i) out.push({ on: birthdayIn(b, p.fromYear), before: all[i - 1].value, after: p.value, until: p.toYear ? addDays(birthdayIn(b, p.toYear + 1), -1) : null, name: "Pinnacle" }); });
  return out;
}

const mean = (l) => l.reduce((a, b) => a + b, 0) / (l.length || 1);

/** Year by year, for the line in the app and for questions about one year. */
export function yearsAhead(person, chart, fromYear, count = 12) {
  const parts = stretchesOf(person, chart, `${fromYear}-01-01`, `${fromYear + count - 1}-12-31`);
  const born = parseDate(person.dob).y;
  const years = Array.from({ length: count }, (_, i) => {
    const year = fromYear + i, mine = parts.filter((p) => p.year === year), main = mine.reduce((a, b) => (daysIn(b) > daysIn(a) ? b : a));
    const score = mine.reduce((t, p) => t + p.score * daysIn(p), 0) / mine.reduce((t, p) => t + daysIn(p), 0);
    return { year, age: year - born, personalYear: main.personalYear, mahadasha: main.mahadasha, antardasha: main.antardasha, pinnacle: main.pinnacle, essence: main.essence, support: score, tone: toneOf(score, chart.tradition), parts: mine, reasons: main.why };
  });
  const windows = [];
  for (const y of years.filter((v) => v.tone === "open")) { const last = windows.at(-1); if (last?.to === y.year - 1) { last.to = y.year; last.score += y.support; last.reasons.push(...y.reasons); } else windows.push({ from: y.year, to: y.year, score: y.support, reasons: [...y.reasons] }); }
  return { years, windows: windows.sort((a, b) => b.score - a.score).slice(0, 3).map((w) => ({ from: w.from, to: w.to, reasons: [...new Set(w.reasons)].slice(0, 3) })) };
}

/** Everything Anka needs to speak about the future of this one person. */
export function forecast(person, chart, today, span = 10) {
  // The last days of a year are no time to be giving advice about that year.
  const start = today.slice(5) > "11-30" ? `${Number(today.slice(0, 4)) + 1}-01-01` : today;
  const first = Number(start.slice(0, 4)), end = `${first + span - 1}-12-31`;
  const parts = stretchesOf(person, chart, start, end), { years } = yearsAhead(person, chart, first, span);
  const open = runs(parts, "open"), hard = runs(parts, "slow");
  const best = {}, quiet = [];
  for (const a of AREAS) {
    const value = (p) => p.area[a] - USUAL[a] + p.score * 0.7;
    const p = parts.filter((x) => daysIn(x) > 45 && x.tone !== "slow" && x.area[a] >= USUAL[a] + 3).sort((x, y) => value(y) - value(x))[0];
    if (p) best[a] = { from: p.from, to: p.to, visitor: p.visitor, personalYear: p.personalYear, reasons: p.why.slice(0, 2) }; else quiet.push(a);
  }
  const age = ageOn(person.dob, today), all = turns(person, chart), past = all.filter((t) => t.on <= today).at(-1) ?? null;
  const back = age >= 24 ? stretchesOf(person, chart, addDays(birthdayIn(parseDate(person.dob), Number(today.slice(0, 4)) - 7), 0), today) : [];
  const over = (list) => list.find((r) => r.to < today) ?? null;
  const months = Array.from({ length: 12 }, (_, i) => { const [y, m] = [first, Number(start.slice(5, 7)) + (start.endsWith("-01") ? 0 : 1) + i]; const at = `${y + Math.floor((m - 1) / 12)}-${String(((m - 1) % 12) + 1).padStart(2, "0")}-15`; return { at, n: cycles(person.dob, at).month, score: monthScore(chart, cycles(person.dob, at).month) }; });
  const ranked = [...months].sort((a, b) => b.score - a.score);
  const f = {
    today, years, open: open.slice(0, 2), hard: hard.slice(0, 2), best, quiet, last: past, next: all.filter((t) => t.on > today).slice(0, 2),
    behind: { hard: over(runs(back, "slow")), open: over(runs(back, "open")) },
    months: { good: ranked.slice(0, 2), thin: ranked.at(-1) }, shape: shapeOf(years, open),
  };
  return { ...f, angle: angleOf(person, f) };
}
function monthScore(chart, n) {
  const [a, b] = chart.lead.map((x) => reduce(x.value));
  return chart.tradition === "indian" ? PULL[relation(a, n)] * 2 + PULL[relation(b, n)] + (chart.indian.loShu.counts[n] ? 0 : -0.5) : (a === n ? 1 : 0) + kin(a, n) * 2 + kin(b, n) - (chart.western.karmicLessons.includes(n) ? 1 : 0);
}

/**
 * What a general answer should be built on. Taken from whatever stands out in this
 * chart; when several things do, the birth date settles it, so it stays the same
 * for one person and differs between people.
 */
function angleOf(person, f) {
  const near = (iso, days) => Math.abs(Date.parse(iso) - Date.parse(f.today)) < days * 864e5, can = [];
  if (["uphill", "wide", "single", "even", "early", "late"].includes(f.shape[0])) can.push("outline", "outline");
  if (f.next[0] && near(f.next[0].on, 550)) can.push("turn", "turn");
  if (f.last && near(f.last.on, 400)) can.push("begun");
  if (f.behind.hard && near(f.behind.hard.to, 1100)) can.push("past");
  if (f.behind.open && near(f.behind.open.to, 1100)) can.push("pastgood");
  if (f.hard[0] && near(f.hard[0].from, 500)) can.push("hard");
  if (f.quiet.some((a) => ["work", "money", "love", "change"].includes(a))) can.push("absent");
  if (f.open[0]) can.push("window");
  if (!can.length) return "outline";
  const seed = [...`${person.dob}${person.fullName}`].reduce((h, c) => (h * 33 + c.charCodeAt(0)) >>> 0, 5381);
  return can[seed % can.length];
}

/** The outline of the decade, in words. This is what makes one person's answer unlike another's. */
function shapeOf(years, open) {
  const n = { open: 0, slow: 0, steady: 0 }; years.forEach((y) => n[y.tone]++);
  const s = years.map((y) => y.support), lean = mean(s.slice(0, 4)) - mean(s.slice(-4)), flips = years.filter((y, i) => i && y.tone !== years[i - 1].tone).length;
  const list = (tone) => years.filter((y) => y.tone === tone).map((y) => y.year).join(", ");
  if (n.slow >= 6) return ["uphill", `Mostly uphill: ${n.slow} of the ten years ask more than they give.${n.open ? ` The exceptions are ${list("open")}.` : " No year stands out as easy."}`];
  if (n.open >= 6) return ["wide", `Unusually open: ${n.open} of the ten years lean their way. The danger is coasting. The hard ones are ${list("slow") || "none"}.`];
  if (!n.open && !open.length) return ["even", "Flat: nothing opens wide in ten years, so choices matter far more than timing."];
  if (n.open <= 1) return ["single", `One real window in ten years: ${n.open ? list("open") : `${formatDate(open[0].from)} to ${formatDate(open[0].to)}`}. Everything else is ordinary or slow.`];
  if (lean >= 1.75) return ["early", `Front-loaded: the best of it is in the next four years, and it gets plainer after that. Open: ${list("open")}. Slow: ${list("slow") || "none"}.`];
  if (lean <= -1.75) return ["late", `Late: the next four years are the slower part and the lift comes afterwards. Open: ${list("open")}. Slow: ${list("slow") || "none"}.`];
  if (flips >= 6) return ["broken", `Stop and start: good and slow years keep alternating, so nothing long should depend on momentum. Open: ${list("open")}. Slow: ${list("slow")}.`];
  return ["mixed", `Mixed. Open: ${list("open")}. Slow: ${list("slow") || "none"}.`];
}
