"use client";

// How each section works, shown with this person's own numbers. Lines are whole
// sentences with blanks, so they can be translated.

import { HandPalm } from "@phosphor-icons/react";
import { motion } from "motion/react";
import { CHALDEAN, LO_SHU, LORE, NUMBER_INFO, PALM_TEXT, TRAITS, P, PERIOD, PYTHAGOREAN, digitSum, nameParts, parseDate, reduce, relation, working } from "@engine";
import { listOf, longDate, monthOf, t } from "@/lib/i18n";
import { personDigits } from "@/lib/kolam";
import { nameOf, type Chart, type Person } from "@/lib/store";
import { Kolam } from "./Kolam";
import { Note, Row, Sign, Tok, type Step } from "./Lesson";
import { planeLine } from "./Numbers";

type Tone = "plain" | "on" | "ghost" | "good" | "hard";
const digits = (n: number | string) => [...String(n)].filter((c) => /\d/.test(c)).map(Number);
const label = (k: string) => t(NUMBER_INFO[k as "mulank"].label);
const plain = (x: string) => x.replace(/<\/?b>/g, "");

/** Digits, then their sum, then the single digit left. One token flies through all of it. */
function sum(id: string, parts: number[], name: string, first: string, last: string): Step[] {
  const total = parts.reduce((a, b) => a + b, 0), end = reduce(total);
  const add = parts.flatMap((n, i) => [...(i ? [<Sign key={`s${i}`}>+</Sign>] : []), <Tok key={i} id={`${id}${i}`} i={i}>{n}</Tok>]);
  const out: Step[] = [{ say: first, show: <Row>{add}</Row> }];
  if (total > 9) out.push({ say: t("Added together they make {total}. We keep adding until one digit is left.", { total }), show: <><Row>{digits(total).map((n, i) => <Tok key={i} id={`${id}${i}`}>{n}</Tok>)}</Row><Note>{working(digits(total))}</Note></> });
  out.push({ say: last, show: <><Tok id={`${id}0`} tone="on">{end}</Tok><Note>{name}</Note></> });
  return out;
}

export function pairLesson(p: Person, c: Chart): Step[] {
  const b = parseDate(p.dob)!;
  if (c.tradition === "western") {
    const w = c.western, first = nameParts(p.fullName)[0].slice(0, 8);
    return [
      { say: t("Life Path comes from the whole birth date: {date}.", { date: longDate(p.dob) }), show: <Row gap>{[reduce(b.m, true), reduce(b.d, true), reduce(digitSum(b.y), true)].map((n, i) => <Tok key={i} id={`l${i}`} i={i} small={[t("month"), t("day"), t("year")][i]}>{n}</Tok>)}</Row> },
      { say: t("Month, day and year are each reduced, then added. 11, 22 and 33 are left whole. That gives {n}.", { n: w.lifePath.value }), show: <><Tok id="l0" tone="on">{w.lifePath.value}</Tok><Note>{label("lifePath")}</Note></> },
      { say: t("Soul Urge listens only to the vowels in the full birth name."), show: <Row>{[...first].map((l, i) => { const v = "AEIOU".includes(l); return <Tok key={i} id={`v${i}`} i={i} tone={v ? "plain" : "ghost"} small={v ? PYTHAGOREAN[l] : undefined}>{l}</Tok>; })}</Row> },
      { say: t("Added up, the vowels come to {n}: what's wanted when nobody is asking.", { n: w.soulUrge.value }), show: <><Tok id="v0" tone="on">{w.soulUrge.value}</Tok><Note>{label("soulUrge")}</Note></> },
      { say: t("The line joins them because neither is read alone. The meeting of the two is the reading."), show: <Row gap><Tok id="l0" tone="on">{w.lifePath.value}</Tok><Tok id="v0" tone="on">{w.soulUrge.value}</Tok></Row> },
    ];
  }
  const i = c.indian;
  const last = `${t(P.ruled(i.mulank.value))} ${t("It's nature: how you act before you think.")}`;
  const day = b.d > 9 ? sum("d", digits(b.d), label("mulank"), t("Mulank uses only the day of birth: {n}.", { n: b.d }), last)
    : [{ say: `${t("Mulank is the day of birth. Here it's {n}, so there's nothing to add.", { n: b.d })} ${last}`, show: <><Tok id="d0" tone="on">{b.d}</Tok><Note>{label("mulank")}</Note></> }];
  return [
    ...day,
    ...sum("b", [...digits(b.d), ...digits(b.m), ...digits(b.y)], label("bhagyank"), t("Bhagyank uses every digit of the birth date."), `${t(P.ruled(i.bhagyank.value))} ${t("It's the road: what life keeps asking for.")}`),
    { say: t({ friend: "Then they meet. {a} and {b} are friends, so they pull together.", opposed: "Then they meet. {a} and {b} are opposed, so they argue.", neutral: "Then they meet. {a} and {b} are neutral, so they take turns." }[i.pair as "friend"], { a: i.mulank.value, b: i.bhagyank.value }), show: <Row gap><Tok id="d0" tone="on" small={t("nature")}>{i.mulank.value}</Tok><Tok id="b0" tone="on" small={t("road")}>{i.bhagyank.value}</Tok></Row> },
  ];
}

export function nameLesson(p: Person, c: Chart): Step[] {
  const word = nameParts(p.callName && nameParts(p.callName).length ? p.callName : p.fullName)[0].slice(0, 9);
  const table = c.tradition === "indian" ? CHALDEAN : PYTHAGOREAN;
  const values = [...word].map((l) => table[l as "A"]), total = values.reduce((a, b) => a + b, 0);
  return [
    { say: t("Every letter has a number. Here's how a name becomes one."), show: <Row>{[...word].map((l, i) => <Tok key={i} id={`n${i}`} i={i}>{l}</Tok>)}</Row> },
    { say: c.tradition === "indian" ? t("The Chaldean table gives letters their values by sound. No letter is ever a 9.") : t("The Pythagorean table counts A to Z in nines: A is 1, B is 2, and after I it starts again."), show: <Row>{[...word].map((l, i) => <Tok key={i} id={`n${i}`} i={i} small={l}>{values[i]}</Tok>)}</Row> },
    { say: t("Added until one digit is left, this name comes to {n}.", { n: reduce(total) }), show: <><Tok id="n0" tone="on">{reduce(total)}</Tok><Note>{working(values)}</Note></> },
    { say: t("Different numbers count different parts: the full name, only vowels, only consonants. Tap any of them to see its own working."), show: <Row gap><Tok id="n0" tone="on" small={t("all letters")}>{c.western.expression.value}</Tok><Tok id="n1" tone="on" small={t("vowels")}>{c.western.soulUrge.value}</Tok><Tok id="n2" tone="on" small={t("consonants")}>{c.western.personality.value}</Tok></Row> },
  ];
}

export function gridLesson(p: Person, c: Chart): Step[] {
  const g = c.indian.loShu;
  const born = g.birth.map((n, i) => ({ n, id: `g${i}` })), extra = g.added.map((n, i) => ({ n, id: `x${i}` }));
  const withMulank = g.added.length === 3 || (g.added.length === 2 && !c.indian.kua);
  const names = [...(withMulank ? ["mulank"] : []), "bhagyank", ...(c.indian.kua ? ["kua"] : [])].map(label);
  const board = (toks: { n: number; id: string }[], o: { missing?: boolean; line?: number[] } = {}) => (
    <div className="board">
      {LO_SHU.flat().map((n) => {
        const here = toks.filter((x) => x.n === n), lit = !o.line || o.line.includes(n);
        return <div key={n} className={lit ? "" : "dim"}>{here.length ? here.slice(0, 4).map((x, i) => <Tok key={x.id} id={x.id} i={i} tone={x.id[0] === "x" ? "good" : "on"}>{x.n}</Tok>) : o.missing ? <Tok id={`m${n}`} tone="ghost">{n}</Tok> : <i className="hole" />}</div>;
      })}
    </div>
  );
  const plane = g.planes.find((x) => x.state === "complete") ?? g.planes.find((x) => x.state === "empty");
  const all = [...born, ...extra];
  return [
    { say: t("Take the digits of the birth date and leave out the zeros."), show: <Row>{born.map((x, i) => <Tok key={x.id} id={x.id} i={i} tone="on">{x.n}</Tok>)}</Row> },
    { say: t("Each digit has a fixed home in this old Chinese square. Every row, column and diagonal of it adds up to 15."), show: board(born) },
    { say: t("Then these join them: {names}. The more often a digit lands, the louder it is.", { names: listOf(names) }), show: board(all) },
    { say: g.missing.length ? t("Empty places are missing numbers: {numbers}. Not a fault, just something learned on purpose.", { numbers: g.missing.join(", ") }) : t("Nothing is missing here, which is rare."), show: board(all, { missing: true }) },
    plane ? { say: `${plane.state === "complete" ? t("Three in a line, all present, make a strength.") : t("Three in a line, all empty, make an open question.")} ${plain(t(planeLine(plane)))}`, show: board(all, { missing: true, line: plane.numbers }) }
      : { say: t("Three present in a line make a strength. Three empty make an open question. Here, nothing tips either way."), show: board(all, { missing: true }) },
  ];
}

const Loop = ({ d }: { d: string }) => (
  <svg viewBox="0 0 240 120" className="loop-art"><motion.path d={d} initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.5, ease: [0.45, 0, 0.15, 1] }} /><circle cx="120" cy="60" r="7" /></svg>
);
export function yearsLesson(p: Person, c: Chart, year: number): Step[] {
  const b = parseDate(p.dob)!, py = reduce(b.d + b.m + reduce(year));
  return [
    { say: t("Every calendar year has its own number for each person. Birth day, birth month, and the year {year}.", { year }), show: <Row gap><Tok id="y0" small={t("day")}>{reduce(b.d)}</Tok><Tok id="y1" i={1} small={t("month")}>{reduce(b.m)}</Tok><Tok id="y2" i={2} small={year}>{reduce(year)}</Tok></Row> },
    { say: `${t("Together: a Personal Year {n}.", { n: py })} ${t(PERIOD[py as 1].year)}`, show: <><Tok id="y0" tone="on">{py}</Tok><Note>{t(PERIOD[py as 1].word)}</Note></> },
    { say: t("The nine years run in order, from beginning to letting go, then start again."), show: <Row>{[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n, i) => <Tok key={n} id={n === py ? "y0" : `c${n}`} i={i} tone={n === py ? "on" : "ghost"}>{n}</Tok>)}</Row> },
    { say: c.tradition === "indian" ? t("We also check the planets ruling that year, Mahadasha and Antardasha. If they're friends of the birth numbers, the line loops: an open year.") : t("We also check the long chapter that year belongs to, the Pinnacle. When both are helpful, the line loops: an open year."), show: <Loop d="M0 20C60 20 156 20 156 60C156 82 140 98 120 98C100 98 84 82 84 60C84 20 180 20 240 20" /> },
    { say: t("When they pull against each other, it dips: a slower year, better for groundwork than for launches."), show: <Loop d="M0 20C70 20 60 98 120 98C180 98 170 20 240 20" /> },
    { say: t("Everyone is measured on the same scale, so the years are not shared out fairly. One person may have six open years in ten, and another none."), show: <Row gap><Tok id="o0" tone="on">6</Tok><Tok id="o1" i={1}>0</Tok></Row> },
  ];
}

export function checkLesson(c: Chart): Step[] {
  const [a] = c.lead, lead = reduce(a.value), ex = [9, 8, 2, 0, 0], total = 19;
  const of = (r: string) => [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((n) => relation(lead, n) === r);
  const tone = (n: number): Tone => ({ friend: "good" as const, neutral: "plain" as const, opposed: "hard" as const })[relation(lead, n) as "friend"];
  const friend = of("friend").find((n) => n !== lead && n !== 1) ?? 5;
  return [
    { say: t("Take any number you live with, like a phone or a house. Letters count too, by their sound."), show: <Row>{ex.map((n, i) => <Tok key={i} id={`k${i}`} i={i}>{n}</Tok>)}</Row> },
    { say: t("Add the digits until one is left."), show: <><Tok id="k0" tone="on">{reduce(total)}</Tok><Note>{working(ex)}</Note></> },
    { say: `${t("Then see how it gets on with {label} {n}.", { label: label(a.key), n: a.value })} ${of("opposed").length ? t("Filled numbers are friends, crossed ones pull against it, and the rest are neutral.") : t("Filled numbers are friends, and the rest are neutral.")}`, show: <Row>{[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n, i) => <Tok key={n} id={n === 1 ? "k0" : `f${n}`} i={i} tone={tone(n)}>{n}</Tok>)}</Row> },
    { say: t("Books differ on which numbers are friends. We use one common Indian table for everyone, and keep to it. It's a tradition, not a warning: nobody needs to change a phone number."), show: <Row gap><Tok id="k0" tone="on">{lead}</Tok><Tok id={`f${friend}`} tone="good">{friend}</Tok></Row> },
  ];
}

export function twoLesson(p: Person, c: Chart): Step[] {
  const [a, b] = c.lead.map((x) => reduce(x.value));
  return [
    { say: t("Two people means four numbers: a nature and a road for each."), show: <div className="duo"><div><Tok id="p0" tone="on" small={t("nature")}>{a}</Tok><Tok id="p1" tone="on" small={t("road")}>{b}</Tok></div><div><Tok id="q0" i={2} tone="good" small={t("nature")}>5</Tok><Tok id="q1" i={3} tone="good" small={t("road")}>9</Tok></div></div> },
    { say: t("Nature against nature shows ordinary days: pace, habits, small arguments."), show: <Row gap><Tok id="p0" tone="on">{a}</Tok><Tok id="q0" tone="good">5</Tok></Row> },
    { say: t("Road against road shows the long run: whether you want to end up in the same place."), show: <Row gap><Tok id="p1" tone="on">{b}</Tok><Tok id="q1" tone="good">9</Tok></Row> },
    { say: t("Last, the nine dots. What's empty in one can be full in the other. That's what two people bring each other."), show: <div className="board">{LO_SHU.flat().map((n, i) => { const mine = c.indian.loShu.counts[n as 1] > 0; return <div key={n}><Tok id={`t${n}`} i={i} tone={mine ? "on" : n % 2 ? "good" : "ghost"}>{n}</Tok></div>; })}</div> },
  ];
}

export function dayLesson(p: Person, date: string, c: { year: number; month: number; day: number }): Step[] {
  const x = parseDate(date)!;
  return [
    { say: t("Start with the year. Here, {year} is a {n}.", { year: x.y, n: c.year }), show: <><Tok id="a0" tone="on">{c.year}</Tok><Note>{x.y}</Note></> },
    { say: t("Add the month: {sum}. That makes a {n} month.", { sum: `${c.year} + ${x.m}`, n: c.month }), show: <Row gap><Tok id="a0" small={t("year")}>{c.year}</Tok><Sign>+</Sign><Tok id="a1" small={monthOf(date)}>{x.m}</Tok><Sign>=</Sign><Tok id="a2" i={3} tone="on">{c.month}</Tok></Row> },
    { say: `${t("Add the date: {sum}. That makes a {n} day.", { sum: `${c.month} + ${x.d}`, n: c.day })} ${t(PERIOD[c.day as 1].word)}.`, show: <Row gap><Tok id="a2" small={t("month")}>{c.month}</Tok><Sign>+</Sign><Tok id="a3" small={t("day")}>{x.d}</Tok><Sign>=</Sign><Tok id="a4" i={3} tone="on">{c.day}</Tok></Row> },
    { say: t("The drawing is a kolam, the pattern drawn at doorsteps each morning in South India. Dots first."), show: <div className="kolam-small"><div className="dots-only">{Array.from({ length: 16 }, (_, i) => <i key={i} style={{ animationDelay: `${i * 40}ms` }} />)}</div></div> },
    { say: t("Then one line around every dot, without lifting the hand. Its turns come from the name, the birth date and the day, so tomorrow's is different."), show: <div className="kolam-small"><Kolam key={date} digits={[...personDigits(p), ...digits(date)]} n={4} draw={2600} /></div> },
  ];
}

export function luckyLesson(p: Person, c: Chart): Step[] {
  const [a] = c.lead, n = c.lucky.from, l = LORE[n as 1];
  const week = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  return [
    { say: t("It all follows from one number: {label} {n}.", { label: label(a.key), n: a.value }), show: <Tok id="k" tone="on">{n}</Tok> },
    { say: t(P.belongs(n)), show: <><Tok id="k" tone="on">{n}</Tok><Note>{t(l.planet)}</Note></> },
    { say: t("Each planet, by tradition, has its own day, colour and direction."), show: <><Tok id="k" tone="on">{n}</Tok><Row><Note>{t(l.day)}</Note><Note i={1}>{t(l.colours[0])}</Note><Note i={2}>{t(l.direction)}</Note></Row></> },
    { say: t("Treat them as small reminders of how you want to be, not as rules. Nothing bad happens on the other six days."), show: <Row>{week.map((d, i) => <Tok key={d} id={d === l.day ? "k" : `d${i}`} i={i} tone={d === l.day ? "on" : "ghost"}>{t(d).slice(0, 1)}</Tok>)}</Row> },
  ];
}

const Hand = ({ right, big }: { right?: boolean; big?: boolean }) => <HandPalm size={big ? 96 : 68} weight="light" style={right ? undefined : { transform: "scaleX(-1)" }} />;
export function palmLesson(c: Chart): Step[] {
  const a = c.lead[0], n = reduce(a.value), trait = Object.values(TRAITS).filter((x) => x.numbers[n]).sort((x, y) => y.numbers[n] - x.numbers[n])[0];
  const [field, values] = Object.entries(trait.palm)[0], line = PALM_TEXT[field][Object.keys(values)[0]];
  return [
    { say: t("Two photos, one of each palm. The hand you write with counts double: by tradition it shows what you've made of yourself."), show: <Row gap><Hand /><Hand right /></Row> },
    { say: t("Your fingertips are blurred on your phone first, so no fingerprint is ever sent or kept."), show: <Row gap><Hand big /></Row> },
    { say: t("The AI only notes which lines are there, such as curved or straight. It isn't told your numbers, so it can't be swayed by them."), show: <Row gap><Hand big /><Note>{t(line[0])}</Note></Row> },
    { say: t("Each line has a traditional meaning, and so does each of your numbers."), show: <Row gap><Note>{t(line[0])}</Note><Tok id="m0" tone="on" small={label(a.key)}>{a.value}</Tok></Row> },
    { say: t("When both say the same thing, it's marked as matched."), show: <Row gap><Tok id="m0" tone="on">{a.value}</Tok><Note>{t(trait.name)}</Note></Row> },
    { say: t("A match means two traditions agree. It isn't proof, and some agreement is only chance."), show: <Row gap><Hand /><Tok id="m0" tone="on">{a.value}</Tok></Row> },
    { say: t("The life line doesn't show how long someone will live. We never read it that way."), show: <Hand big /> },
  ];
}
