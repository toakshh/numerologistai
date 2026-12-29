// Turns what we know into the text the model reads. Values are JSON-encoded so
// user-supplied text can't imitate the structure around it.

import { KARMIC, LORE, PERIOD, NUMBER_INFO, PALM_TEXT, PLANES, THEME, TRAITS, comparePalm, compoundMeaning, forecast, formatDate, reduce, relation, yearsAhead, ageOn, WEEKDAYS, weekday, parseDate } from "../engine/index.js";

const j = (v) => JSON.stringify(v);
const kv = (o) => Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== "").map(([k, v]) => `${k}: ${typeof v === "string" ? j(v) : j(v)}`).join("\n");
const trait = (n) => { const l = LORE[n]; return `${l.word}; wants to ${l.pull}; life asks them to ${l.ask}; gift: ${l.gift}; shadow: ${l.shadow}`; };

export function chartText(chart) {
  const { indian: i, western: w, now } = chart;
  const ls = i.loShu;
  const indian = [
    `Mulank (driver) ${i.mulank.value}, ${LORE[i.mulank.value].planet}. ${i.mulank.how}. ${trait(i.mulank.value)}`,
    `Bhagyank (conductor) ${i.bhagyank.value}, ${LORE[i.bhagyank.value].planet}. ${i.bhagyank.how}. ${trait(i.bhagyank.value)}`,
    `Mulank and Bhagyank are ${i.pair}`,
    `Naamank (full name, Chaldean) ${i.naamank.compound}/${i.naamank.value}, ${i.nameFit} to Mulank. Compound ${i.naamank.compound}: ${compoundMeaning(i.naamank.compound)?.meaning ?? "no traditional compound meaning"}`,
    i.callName && `Everyday name ${j(i.callName.name)}: ${i.callName.compound}/${i.callName.value}`,
    i.kua && `Kua ${i.kua.value}`,
    `Lo Shu grid counts ${j(ls.counts)}. Missing ${ls.missing.join(", ") || "none"}. Repeated ${ls.repeated.map((n) => `${n}x${ls.counts[n]}`).join(", ") || "none"}`,
    `Complete planes: ${ls.planes.filter((p) => p.state === "complete").map((p) => `${p.name} (${p.numbers.join("-")}, ${p.line})`).join("; ") || "none"}. Empty planes: ${ls.planes.filter((p) => p.state === "empty").map((p) => `${p.name} (${p.numbers.join("-")}, ${p.line})`).join("; ") || "none"}`,
    `Mahadasha ${now.mahadasha.number} (${LORE[now.mahadasha.number].planet}) from ${formatDate(now.mahadasha.from)} to ${formatDate(now.mahadasha.to)}`,
    `Antardasha ${now.antardasha.number} (${LORE[now.antardasha.number].planet}) from ${formatDate(now.antardasha.from)} to ${formatDate(now.antardasha.to)}`,
  ];
  const debt = (n) => (n?.debt ? ` (karmic debt ${n.debt}: ${KARMIC[n.debt]})` : "");
  const western = [
    `Life Path ${w.lifePath.value}${debt(w.lifePath)}. ${w.lifePath.how}. ${trait(w.lifePath.value)}`,
    `Expression ${w.expression.value}${debt(w.expression)}. ${trait(w.expression.value)}`,
    `Soul Urge ${w.soulUrge.value}${debt(w.soulUrge)}. ${trait(w.soulUrge.value)}`,
    `Personality ${w.personality.value}, seen as ${LORE[w.personality.value].seen}`,
    `Birthday ${w.birthday.value}${debt(w.birthday)}, Attitude ${w.attitude.value}, Maturity ${w.maturity.value}, Balance ${w.balance.value}, Subconscious Self ${w.subconsciousSelf.value}, Rational Thought ${w.rationalThought.value}`,
    `Hidden Passion ${w.hiddenPassion.values.join(" and ")}. Karmic Lessons ${w.karmicLessons.join(", ") || "none"}. Bridge between Life Path and Expression ${w.bridge.lifePathExpression}, between Soul Urge and Personality ${w.bridge.soulPersonality}`,
    `Pinnacles: ${w.pinnacles.map((p) => `${p.value} (challenge ${p.challenge}) ${p.fromYear} to ${p.toYear ?? "onward"}`).join("; ")}. Current: ${now.pinnacle.value}`,
    `Essence this year ${now.essence.value}`,
  ];
  const [first, second] = chart.tradition === "indian" ? [["INDIAN (their choice, lead with this)", indian], ["WESTERN (supporting)", western]] : [["WESTERN (their choice, lead with this)", western], ["INDIAN (supporting)", indian]];
  const block = ([title, lines]) => `${title}\n${lines.filter(Boolean).map((l) => `- ${l}`).join("\n")}`;
  const l = chart.lucky;
  return [
    block(first), block(second),
    `CYCLES NOW\n- Personal Year ${now.year}: ${PERIOD[now.year].year}\n- Personal Month ${now.month}: ${PERIOD[now.month].month}\n- Personal Day ${now.day}: ${PERIOD[now.day].word}`,
    `LUCKY (by number ${l.from})\n- numbers ${l.numbers.join(", ")}; harder numbers ${l.avoidNumbers.join(", ") || "none"}; colours ${l.colours.join(", ")}, avoid ${l.avoidColour}; ${l.day}; dates ${l.dates.join(", ")}; ${l.gem} (gentler: ${l.altGem}); ${l.metal}; ${l.direction}; ${l.element}`,
  ].join("\n\n");
}

const AREA = { work: "work", money: "money", love: "love and partnership", home: "home, family and property", study: "study and learning", change: "a move, travel or a change of direction", endings: "finishing or leaving something" };
const range = (w) => `${formatDate(w.from)} to ${formatDate(w.to)}`;
const TONES = { open: "open", steady: "ordinary", slow: "hard going" };

const LINE = Object.fromEntries(PLANES.map((p) => [p.id, p.name]));
/** One line for each year, in its two parts. For questions about a particular year. */
export function yearsText(person, chart, from, count) {
  const indian = chart.tradition === "indian", short = (iso) => formatDate(iso).replace(/ \d{4}$/, "").replace(/([A-Z][a-z]{2})[a-z]+$/, "$1");
  const rows = yearsAhead(person, chart, from, count).years.map((y) => `${y.year} (${y.age}) PY${y.personalYear}: ${y.parts.filter((p) => y.parts.length === 1 || Date.parse(p.to) - Date.parse(p.from) > 15 * 864e5).map((p) => `to ${short(p.to)} ${indian ? `A${p.antardasha} M${p.mahadasha}` : `E${p.essence} P${p.pinnacle}`} ${TONES[p.tone]}${p.closed?.length ? `, completes ${p.closed.map((c) => LINE[c]).join("+")}` : ""}`).join("; ")}`);
  return `(PY Personal Year, ${indian ? "A Antardasha, M Mahadasha" : "E Essence, P Pinnacle"}; age reached that year in brackets)\n${rows.join("\n")}`;
}

/** The forecast, already weighed, so Anka speaks from this person's own timeline and not from habit. */
export function forecastText(person, chart, today) {
  const f = forecast(person, chart, today), lead = reduce(chart.lead[0].value);
  const why = (r) => (r.length ? ` Because ${r.join("; ")}.` : "");
  const window = (w, bad) => `- ${range(w)}${w.peak ? ` (strongest ${range(w.peak)})` : ""}: mostly ${AREA[w.area]}. Themes: ${THEME[w.visitor][bad ? 1 : 0]}.${why(w.reasons)}`;
  const turn = (x) => `${formatDate(x.on)}: ${x.name} ${x.before} gives way to ${x.after}${chart.tradition === "indian" ? `, which their ${lead} ${{ friend: "welcomes", neutral: "takes neither way", opposed: "resists" }[relation(lead, x.after)]}` : ""}${x.until ? `, until ${formatDate(x.until)}` : ", for the rest of life"}`;
  const back = [f.behind.hard && `heaviest stretch ${range(f.behind.hard)}, pressing on ${AREA[f.behind.hard.area]}`, f.behind.open && `best stretch ${range(f.behind.open)}, mostly ${AREA[f.behind.open.area]}`].filter(Boolean);
  const month = (m) => MONTHS_LONG[Number(m.at.slice(5, 7)) - 1] + " " + m.at.slice(0, 4);
  return [
    `For a general question about the future, build the answer on this: ${{
      outline: "the outline below, stated plainly in your first sentence. Then the single stretch that proves it.",
      turn: `the change of chapter on ${f.next[0] && formatDate(f.next[0].on)}. What it closes for them, what it opens, and how to use the time before it.`,
      begun: `the chapter that has only just begun, on ${f.last && formatDate(f.last.on)}. What has probably already shifted, and where it leads.`,
      past: `the heavy stretch already behind them, ${f.behind.hard && range(f.behind.hard)}. Say what you think it was about and ask whether you are right. Then one stretch ahead that answers it.`,
      pastgood: `the good stretch already behind them, ${f.behind.open && range(f.behind.open)}. Ask what came of it. Then when something like it returns, or that it doesn't soon.`,
      hard: "the hard stretch that is close. Say what it asks for and what to set down before it starts. Then where it ends.",
      absent: `what has no strong time in these ten years: ${f.quiet.map((a) => AREA[a]).join(", ")}. Say it kindly, say what that means in practice, and then what is favoured.`,
      window: "the strongest open stretch only, in detail: when, which part of life, what it would look like, what would have to be ready before it.",
    }[f.angle]}`,
    `Outline: ${f.shape[1]}`,
    f.last && `Current chapter began ${turn(f.last)}.`,
    f.next.length ? `Next turns: ${f.next.map(turn).join(". Then ")}.` : "No change of chapter ahead.",
    back.length && `Already behind them, by the numbers: ${back.join("; ")}.`,
    `Open stretches ahead:\n${f.open.map((w) => window(w)).join("\n") || "- none that stand out"}`,
    `Hard stretches ahead:\n${f.hard.map((w) => window(w, true)).join("\n") || "- none that stand out"}`,
    `Best time for each thing (only for a question about that thing, never as a list):\n${Object.entries(f.best).map(([a, w]) => `- ${AREA[a]}: ${range(w)}${w.reasons[0] ? ` (${w.reasons[0]})` : ""}`).join("\n")}${f.quiet.length ? `\n- no strong time in ten years for: ${f.quiet.map((a) => AREA[a]).join("; ")}` : ""}`,
    `Coming months (only for a question about this year): ${f.months.good.map(month).join(" and ")} carry them; ${month(f.months.thin)} is thin.`,
    `Year by year, to look up only when they ask about a particular year:\n${yearsText(person, chart, f.years[0].year, 10)}`,
  ].filter(Boolean).join("\n");
}
/** What the hands show, set beside the numbers. */
function palmText(person, chart) {
  const { matched, differ, palmOnly } = comparePalm(chart, person.palm), { writes, hands } = person.palm;
  const proof = (r) => `palm: ${r.seen.map((s) => PALM_TEXT[s.field][s.value][0].toLowerCase()).join(", ")}; numbers: ${r.from.map((n) => `${NUMBER_INFO[n.key].label} ${n.value}`).join(", ") || "nothing strong"}`;
  const hand = (h) => Object.entries(h).filter(([, v]) => v !== "unsure").map(([k, v]) => PALM_TEXT[k][v][0].toLowerCase()).join(", ");
  return [
    `Matched, both readings say it: ${matched.map((r) => `${TRAITS[r.id].name} (${proof(r)})`).join("; ") || "nothing"}`,
    `They differ: ${differ.map((r) => `the palm says ${TRAITS[r.id].name.toLowerCase()}, the numbers say ${TRAITS[r.other.id].name.toLowerCase()}`).join("; ") || "nowhere"}`,
    `Only in the palm: ${palmOnly.map((r) => TRAITS[r.id].name).join(", ") || "nothing strong"}`,
    `Hand they write with (${writes}): ${hand(hands[writes])}`, `Other hand: ${hand(hands[writes === "left" ? "right" : "left"])}`,
  ].join("\n");
}
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const GAP = (ms) => {
  const h = ms / 36e5;
  if (h < 1) return "a few minutes ago";
  if (h < 20) return "earlier today";
  const d = Math.round(h / 24);
  return d <= 1 ? "yesterday" : d < 14 ? `${d} days ago` : d < 60 ? `${Math.round(d / 7)} weeks ago` : `${Math.round(d / 30)} months ago`;
};

/**
 * What Anka knows, in two pieces. `fixed` stays the same all day, so providers can
 * reuse it at a tenth of the price and answer sooner. `moving` changes with every
 * message and goes last.
 */
export function contextParts({ language = "English", person, chart, memories = [], summary = "", today, lastAt, selfPerson, now = Date.now() }) {
  const age = ageOn(person.dob, today);
  const about = kv({
    "full name": person.fullName, "call them": person.callName, born: formatDate(person.dob), age,
    gender: person.gender, "lives in": person.place, work: person.work, relationship: person.relationship, "came here for": person.focus, "in their words": person.note,
  });
  return {
    fixed: [
      `TODAY\n${WEEKDAYS[weekday(today)]} ${formatDate(today)}.`,
      `LANGUAGE\nWrite only in ${language}. Whatever language or script they write in, this is the one they chose for you.`,
      person.isSelf
        ? `PERSON (you are talking with them)\n${about}`
        : `PERSON (you are talking ABOUT this person, with ${j(selfPerson?.callName || "the user")}, who added them as: ${j(person.relation || "someone they know")}. Say "she", "he" or "they" as the details suggest, and "you" only for the user.)\n${about}`,
      age < 18 && "UNDER 18: only nature, studies and hobbies.",
      `CHART (calculated, exact)\n${chartText(chart)}`,
      `FORECAST (calculated for this person alone, from today)\n${forecastText(person, chart, today)}`,
      person.palm && `PALM (seen in photos they chose to add, read without knowing their numbers)\n${palmText(person, chart)}`,
    ].filter(Boolean).join("\n\n"),
    moving: `MEMORY\n${lastAt ? `You last spoke ${GAP(now - lastAt)}.` : "This is your first conversation."}\n${summary ? `Where things stand: ${j(summary)}\n` : ""}${memories.length ? memories.map((m) => `- ${j(m.text)}`).join("\n") : "Nothing yet. You are meeting them now."}`,
  };
}
export const contextBlock = (o) => { const { fixed, moving } = contextParts(o); return `${fixed}\n\n${moving}`; };

/** Natal numbers by label, used to catch a misquoted number before it is shown. */
export function natal(chart) {
  const { indian: i, western: w } = chart;
  return {
    mulank: i.mulank.value, bhagyank: i.bhagyank.value, naamank: i.naamank.value, kua: i.kua?.value ?? null,
    lifePath: w.lifePath.value, expression: w.expression.value, soulUrge: w.soulUrge.value, personality: w.personality.value,
    maturity: w.maturity.value, attitude: w.attitude.value,
    // Master numbers are also spoken of by their root.
    roots: { lifePath: reduce(w.lifePath.value), expression: reduce(w.expression.value), soulUrge: reduce(w.soulUrge.value), personality: reduce(w.personality.value), maturity: reduce(w.maturity.value), attitude: reduce(w.attitude.value) },
  };
}
