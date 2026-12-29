"use client";

import { ArrowRight } from "@phosphor-icons/react";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { LIMITS, LO_SHU, LORE, NUMBER_INFO, P, PLANES, checkDate, checkName, checkNumber, compatibility, firstWords, parseDate, yearsAhead } from "@engine";
import { tap } from "@/lib/device";
import { plain } from "@/lib/input";
import { dayMonth, listOf, longDate, m, rich, t, weekdayOf } from "@/lib/i18n";
import { activePerson, askAnka, chartOf, nameOf, useStore, type Chart, type Person } from "@/lib/store";
import { valueOf, type NumberKey } from "@/lib/words";
import { Lesson } from "./Lesson";
import { checkLesson, gridLesson, nameLesson, pairLesson, twoLesson, yearsLesson } from "./lessons";
import { NumberSheet } from "./NumberSheet";
import { AREA, Matched, Palms, usePalms } from "./Palm";
import { PeopleButton, PersonForm } from "./People";
import { Field } from "./ui";

export function Numbers() {
  const person = useStore(activePerson)!;
  const today = useStore((s) => s.today);
  const chart = chartOf(person);
  const [open, setOpen] = useState<NumberKey | null>(null);
  const [a, b] = chart.lead;
  const keys: NumberKey[] = chart.tradition === "indian" ? ["naamank", "kua", "lifePath", "expression", "soulUrge", "maturity"] : ["expression", "personality", "birthday", "maturity", "mulank", "bhagyank"];
  return (
    <div className="scroll">
      <header className="page-top"><h1>{person.isSelf ? t("Your numbers") : t("{name}'s numbers", { name: nameOf(person) })}</h1><PeopleButton /></header>
      <Pair a={a} b={b} onOpen={setOpen} />
      <div className="lead-row"><p className="lead">{t(firstWords(person, chart).tie)}</p><Lesson title={t("Your two leading numbers")} steps={() => pairLesson(person, chart)} /></div>
      <section className="block">
        <div className="head"><h2>{t("The rest of the picture")}</h2><Lesson title={t("Numbers from a name")} steps={() => nameLesson(person, chart)} /></div>
        <ul className="nums">{keys.filter((k) => valueOf(chart, k) !== null).map((k) => (
          <li key={k}><button type="button" onClick={() => { setOpen(k); tap(); }}><b>{valueOf(chart, k)}</b><span>{t(NUMBER_INFO[k].label)}<small>{t(LORE[valueOf(chart, k) as 1].word)}</small></span></button></li>
        ))}</ul>
      </section>
      <Grid person={person} chart={chart} />
      <Years person={person} chart={chart} from={parseDate(today)!.y} />
      <Palms person={person} chart={chart} />
      <Check person={person} chart={chart} />
      <Two person={person} chart={chart} />
      {open && <NumberSheet person={person} chart={chart} k={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** The two leading numbers, held by a single line. */
function Pair({ a, b, onOpen }: { a: Chart["lead"][number]; b: Chart["lead"][number]; onOpen: (k: NumberKey) => void }) {
  const still = useReducedMotion();
  // One stroke: in from the left, around the first number, across, around the second, out.
  const d = "M-12 22C50 22 142 28 142 97C142 138 119 172 90 172C61 172 38 138 38 97C38 50 66 22 104 22C152 22 164 60 180 97C196 134 208 172 256 172C294 172 322 144 322 97C322 56 299 22 270 22C241 22 218 56 218 97C218 166 310 172 372 172";
  return (
    <div className="pair">
      <svg viewBox="0 0 360 200" preserveAspectRatio="xMidYMid meet" aria-hidden>
        <motion.path d={d} initial={still ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.8, ease: [0.45, 0, 0.15, 1] }} />
      </svg>
      {[a, b].map((x) => (
        <button key={x.key} type="button" onClick={() => { onOpen(x.key as NumberKey); tap(); }}>
          <b>{x.value}</b><span>{t(NUMBER_INFO[x.key as "mulank"].label)}<small>{t(LORE[x.value as 1].word)}</small></span>
        </button>
      ))}
    </div>
  );
}

const PLANE_FULL: Record<string, string> = {
  mind: m("<b>Mind line, complete.</b> Strong in memory, planning and quick thinking."), heart: m("<b>Heart line, complete.</b> Strong in feeling, faith and expression."),
  hands: m("<b>Hands line, complete.</b> Strong at getting things built, earned and finished."), vision: m("<b>Vision line, complete.</b> Strong in ideas that arrive with a plan attached."),
  will: m("<b>Will line, complete.</b> Strong staying power once you have decided."), action: m("<b>Action line, complete.</b> Strong at moving first and working it out on the way."),
  fortune: m("<b>Fortune line, complete.</b> Effort tends to be noticed and rewarded."), property: m("<b>Property line, complete.</b> Strong with security, land and things that last."),
};
const PLANE_OPEN: Record<string, string> = {
  mind: m("<b>Mind line, empty.</b> The open question is memory, planning and quick thinking."), heart: m("<b>Heart line, empty.</b> The open question is feeling, faith and expression."),
  hands: m("<b>Hands line, empty.</b> The open question is getting things built, earned and finished."), vision: m("<b>Vision line, empty.</b> The open question is turning ideas into plans."),
  will: m("<b>Will line, empty.</b> The open question is staying power once you have decided."), action: m("<b>Action line, empty.</b> The open question is moving first and working it out on the way."),
  fortune: m("<b>Fortune line, empty.</b> The open question is having your effort noticed."), property: m("<b>Property line, empty.</b> The open question is security, land and things that last."),
};
const PLANE_NAME: Record<string, string> = { mind: m("Mind"), heart: m("Heart"), hands: m("Hands"), vision: m("Vision"), will: m("Will"), action: m("Action"), fortune: m("Fortune"), property: m("Property") };
/** What a line of three says, complete or empty. */
export const planeLine = (p: { id: string; state: string }) => (p.state === "complete" ? PLANE_FULL : PLANE_OPEN)[p.id];

function Grid({ person, chart }: { person: Person; chart: Chart }) {
  const g = chart.indian.loShu;
  const full = g.planes.filter((p) => p.state === "complete"), empty = g.planes.filter((p) => p.state === "empty");
  const [plane, setPlane] = useState<string | null>((full[0] ?? empty[0])?.id ?? null);
  const [n, setN] = useState<number | null>(null);
  const chosen = g.planes.find((p) => p.id === plane);
  const at = (x: number) => { for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) if (LO_SHU[r][c] === x) return [c * 100 + 50, r * 100 + 50]; return [0, 0]; };
  const ends = chosen && [at(chosen.numbers[0]), at(chosen.numbers[2])];
  // A closed loop held around the three dots of a plane.
  const loop = ends && (() => {
    const [[x1, y1], [x2, y2]] = ends, len = Math.hypot(x2 - x1, y2 - y1), ux = ((x2 - x1) / len) * 42, uy = ((y2 - y1) / len) * 42;
    return `M${x1 - uy} ${y1 + ux}A42 42 0 0 1 ${x1 + uy} ${y1 - ux}L${x2 + uy} ${y2 - ux}A42 42 0 0 1 ${x2 - uy} ${y2 + ux}Z`;
  })();
  const count = n ? g.counts[n as 1] : 0;
  return (
    <section className="block grid-block">
      <div className="head"><h2>{t("The nine dots")}</h2><Lesson title={t("The nine dots")} steps={() => gridLesson(person, chart)} /></div>
      <p className="quiet">{t("The birth date, laid out on the Lo Shu grid. Tap a dot.")}</p>
      <div className="lo">
        <svg viewBox="0 0 300 300" aria-hidden>{loop && <path key={plane} d={loop} pathLength={1} className={chosen!.state === "empty" ? "lo-loop lo-gap" : "lo-loop"} />}</svg>
        {LO_SHU.flat().map((x) => (
          <button key={x} type="button" className={`lo-dot c${Math.min(g.counts[x as 1], 4)} ${n === x ? "on" : ""}`} aria-pressed={n === x} aria-label={g.counts[x as 1] === 0 ? t("{n}, missing", { n: x }) : t("{n}, times: {count}", { n: x, count: g.counts[x as 1] })} onClick={() => { setN(n === x ? null : x); tap(); }}>
            <span>{x}</span>{g.counts[x as 1] > 1 && <small>x{g.counts[x as 1]}</small>}
          </button>
        ))}
      </div>
      <div className="lo-say" aria-live="polite">
        {n ? <p><b>{n}, {t(LORE[n as 1].word)}.</b> {t(count === 0 ? P.missing(n) : count > 2 ? P.loud(n) : P.present(n))}</p>
          : chosen ? <p>{rich(planeLine(chosen))}</p>
          : <p>{t("No line is complete or empty. That's an even spread, which makes for someone adaptable.")}</p>}
      </div>
      {full.length + empty.length > 1 && <div className="pills">{[...full, ...empty].map((p) => <button key={p.id} type="button" aria-pressed={plane === p.id && !n} className={plane === p.id && !n ? "on" : ""} onClick={() => { setPlane(p.id); setN(null); tap(); }}>{t(PLANE_NAME[p.id])}{p.state === "empty" && <small>{t("open")}</small>}</button>)}</div>}
    </section>
  );
}

const CELL = 68, MID = 72, R = 23, LEVEL = 42;
const YEAR_IS: Record<string, string> = { open: m("An open year."), steady: m("An ordinary year."), slow: m("A harder year.") };
const TONE: Record<string, string> = { open: m("open year"), steady: m("steady year"), slow: m("slower year") };
function Years({ person, chart, from }: { person: Person; chart: Chart; from: number }) {
  const { years, windows } = useMemo(() => yearsAhead(person, chart, from, 13), [person, chart, from]);
  const [year, setYear] = useState(windows[0]?.from ?? from);
  const y = years.find((v) => v.year === year)!;
  const still = useReducedMotion();
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => { const i = years.findIndex((v) => v.year === year); row.current?.scrollTo({ left: i * CELL - row.current.clientWidth / 2 + CELL / 2 }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // One line, level between years: it loops around open years, passes over steady ones and dips under slow ones.
  const d = years.reduce((p, v, i) => {
    const x = i * CELL + CELL / 2, end = x + CELL / 2, low = MID + 28;
    if (v.tone === "open") return `${p}C${x - 10} ${LEVEL} ${x + R} ${LEVEL} ${x + R} ${MID}C${x + R} ${MID + 15} ${x + 12} ${low} ${x} ${low}C${x - 12} ${low} ${x - R} ${MID + 15} ${x - R} ${MID}C${x - R} ${LEVEL} ${x + 10} ${LEVEL} ${end} ${LEVEL}`;
    if (v.tone === "slow") return `${p}C${x - 10} ${LEVEL} ${x - 26} ${low} ${x} ${low}C${x + 26} ${low} ${x + 10} ${LEVEL} ${end} ${LEVEL}`;
    return `${p}C${x - 18} ${LEVEL} ${x - 16} ${LEVEL - 10} ${x} ${LEVEL - 10}C${x + 16} ${LEVEL - 10} ${x + 18} ${LEVEL} ${end} ${LEVEL}`;
  }, `M-20 ${LEVEL}L0 ${LEVEL}`);
  // The birthday splits a year in two. Leave out a last few days, and join halves that say the same.
  const parts = y.parts.filter((p) => y.parts.length === 1 || Date.parse(p.to) - Date.parse(p.from) > 15 * 864e5).filter((p, i, all) => !i || p.visitor !== all[i - 1].visitor || (p.tone === "slow") !== (all[i - 1].tone === "slow"));
  const both = (pick: (p: (typeof parts)[number]) => number | undefined) => [...new Set(y.parts.map(pick))].join(" \u2192 ");
  const closed = parts.flatMap((p) => p.closed ?? [])[0], arrives = closed ? PLANES.find((p) => p.id === closed)!.numbers.filter((n) => !chart.indian.loShu.counts[n as 1]) : [];
  const agrees = usePalms(person, chart)?.times.filter((w) => Number(w.from.slice(0, 4)) <= year && Number(w.to.slice(0, 4)) >= year) ?? [];
  const hardYears = years.filter((v) => v.tone === "slow").length;
  const span = (w: { from: number; to: number }) => (w.from === w.to ? String(w.from) : `${w.from}-${w.to}`);
  return (
    <section className="block years">
      <div className="head"><h2>{t("The years ahead")}</h2><Lesson title={t("The years ahead")} steps={() => yearsLesson(person, chart, year)} /></div>
      <p>{!windows.length ? hardYears > 6 ? t("These years ask more than they give. Better to know it than to be promised otherwise.") : t("No single stretch stands out. The line runs even.") : windows[1] ? rich("The line opens widest in <b>{first}</b>, and again in <b>{second}</b>.", { first: span(windows[0]), second: span(windows[1]) }) : rich("The line opens widest in <b>{first}</b>.", { first: span(windows[0]) })} {t("Loops are open years. Dips are slower ones.")}</p>
      <div className="years-row" ref={row} role="radiogroup" aria-label={t("Year")}>
        <div style={{ width: years.length * CELL }}>
          <svg width={years.length * CELL} height={132} aria-hidden><motion.path d={d} initial={still ? false : { pathLength: 0 }} whileInView={{ pathLength: 1 }} viewport={{ once: true }} transition={{ duration: 2.4, ease: [0.45, 0, 0.15, 1] }} /></svg>
          {years.map((v, i) => <button key={v.year} type="button" role="radio" aria-checked={v.year === year} style={{ left: i * CELL }} className={`tone-${v.tone}`} aria-label={`${v.year}, ${t(TONE[v.tone])}`} onClick={() => { setYear(v.year); tap(); }}><i aria-hidden /><span>{v.year}</span></button>)}
        </div>
      </div>
      <div className="year-say" aria-live="polite">
        <p><b>{t("{year}, at {age}.", { year: y.year, age: y.age })}</b> {t(YEAR_IS[y.tone])}</p>
        {parts.map((p, i) => <p key={p.from}>{parts.length > 1 && <b>{i ? t("From {date}:", { date: dayMonth(p.from) }) : t("Until {date}:", { date: dayMonth(p.to) })} </b>}{t(person.isSelf ? P.visit(p.visitor, p.tone === "slow") : P.theirVisit(p.visitor, p.tone === "slow"))}</p>)}
        {closed && arrives.length > 0 && <p>{t("{numbers}, missing from the birth date, arrives and completes the {line} line.", { numbers: listOf(arrives), line: t(PLANE_NAME[closed]) })}</p>}
        {agrees.map((w) => <p key={w.area} className="match-line"><Matched />{t("Your strongest time for {area}, and your palm points the same way.", { area: t(AREA[w.area]) })}</p>)}
        <p className="quiet">{chart.tradition === "indian" ? t("Personal Year {y}, Mahadasha {maha}, Antardasha {antar}", { y: y.personalYear, maha: both((p) => p.mahadasha), antar: both((p) => p.antardasha) }) : t("Personal Year {y}, Pinnacle {pin}, Essence {ess}", { y: y.personalYear, pin: both((p) => p.pinnacle), ess: both((p) => p.essence) })}</p>
      </div>
      <button type="button" className="ask" onClick={() => askAnka(person.isSelf ? t("What should I expect from {year}, and how do I prepare for it?", { year }) : t("What does {year} look like for {name}?", { year, name: nameOf(person) }))}><span>{t("Ask Anka about {year}", { year })}</span><ArrowRight size={20} /></button>
    </section>
  );
}

const KINDS = [["mobile", m("Phone"), m("Phone number"), "98200 11223"], ["name", m("Name"), m("Name"), m("A brand, a baby, a new spelling")], ["house", m("House"), m("House number"), "B-1204"], ["vehicle", m("Vehicle"), m("Vehicle number"), "MH 12 AB 1234"], ["date", m("Date"), m("Date"), ""]] as const;
const VERDICT = { supports: m("Works with you"), fine: m("Neutral for you"), rubs: m("Works against the grain") };
function Check({ person, chart }: { person: Person; chart: Chart }) {
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>("mobile");
  const [v, setV] = useState("");
  const r = useMemo(() => {
    if (!v.trim()) return null;
    if (kind === "name") { const x = checkName(chart, v); return x && { value: x.value, verdict: x.verdict, how: x.how, more: t(P.compound(x.compound) ?? P.ruled(x.value)) }; }
    if (kind === "date") { const x = checkDate(chart, person, v, "other"); return x && { value: x.dayNumber, verdict: x.verdict, how: `${weekdayOf(v)}, ${longDate(v)}`, more: x.reasons.length ? x.reasons.map((y) => t(y)).join(" ") : t("Nothing strong either way.") }; }
    const x = checkNumber(chart, kind, v);
    return x && { value: x.value, verdict: x.verdict, how: x.how, more: `${t(P.ruled(x.value))}${x.fills.length ? ` ${t("It carries {numbers}, missing from the birth date.", { numbers: listOf(x.fills) })}` : ""}` };
  }, [kind, v, chart, person]);
  const spec = KINDS.find(([k]) => k === kind)!;
  return (
    <section className="block check">
      <div className="head"><h2>{t("Check something")}</h2><Lesson title={t("Checking a number")} steps={() => checkLesson(chart)} /></div>
      <p className="quiet">{t("Worked out on your phone. Nothing is sent.")}</p>
      <div className="pills" role="radiogroup" aria-label={t("What to check")}>{KINDS.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? "on" : ""} onClick={() => { setKind(k); setV(""); tap(); }}>{t(l)}</button>)}</div>
      <Field label={t(spec[2])} hint={v && !r ? (kind === "name" ? t("Use English letters.") : t("Keep going. It needs a few more digits.")) : undefined}>
        {(p) => <input {...p} type={kind === "date" ? "date" : "text"} inputMode={kind === "mobile" ? "tel" : "text"} autoComplete="off" placeholder={t(spec[3])} maxLength={LIMITS.check} value={v} onChange={(e) => setV(plain(e.target.value))} />}
      </Field>
      <div aria-live="polite">{r && <div className={`verdict v-${r.verdict}`} key={`${r.value}${r.verdict}`}><b>{r.value}</b><div><p>{t(VERDICT[r.verdict as "fine"])}</p><p className="quiet">{r.more}</p><p className="quiet">{r.how}</p></div></div>}</div>
    </section>
  );
}

const DAILY = { flows: m("<b>Day to day</b> You understand each other's pace without explaining."), even: m("<b>Day to day</b> Neither of you gets in the other's way."), friction: m("<b>Day to day</b> Your instincts collide over small things. Agree on the small things early.") };
const ROAD = { "same direction": m("<b>Long run</b> You want to end up in the same place."), parallel: m("<b>Long run</b> Your roads run side by side. Meet on purpose."), "different directions": m("<b>Long run</b> You're building different lives. Talk about where, not only how.") };
const HEAD = { easy: m("This one comes easily."), workable: m("This works, with some care."), "takes effort": m("This takes effort, on both sides.") };
const TRAIT = { 1: m("initiative"), 2: m("tenderness"), 3: m("good counsel"), 4: m("order"), 5: m("movement"), 6: m("warmth"), 7: m("depth"), 8: m("staying power"), 9: m("courage") };
function Two({ person, chart }: { person: Person; chart: Chart }) {
  const people = useStore((s) => s.people);
  const others = people.filter((p) => p.id !== person.id);
  const [id, setId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const other = others.find((p) => p.id === id);
  const r = other && compatibility(chart, chartOf(other));
  const name = nameOf(person), them = other ? nameOf(other) : "";
  const traits = (ns: number[]) => listOf(ns.slice(0, 3).map((x) => t(TRAIT[x as 1])));
  return (
    <section className="block two">
      <div className="head"><h2>{t("Two people")}</h2><Lesson title={t("Two people")} steps={() => twoLesson(person, chart)} /></div>
      <p className="quiet">{!others.length ? t("Add someone to see how the two of you fit.") : person.isSelf ? t("See how you and someone else fit.") : t("See how {name} and someone else fit.", { name })}</p>
      <div className="pills" role="radiogroup" aria-label={t("Compare with")}>{others.map((p) => <button key={p.id} type="button" role="radio" aria-checked={id === p.id} className={id === p.id ? "on" : ""} onClick={() => { setId(p.id); tap(); }}>{nameOf(p)}</button>)}<button type="button" onClick={() => setAdding(true)}>{t("Add someone")}</button></div>
      {r && other && <div className="two-say" aria-live="polite">
        <p className="two-head">{t(HEAD[r.verdict as "easy"])}</p>
        <p>{rich(DAILY[r.daily as "even"])}</p>
        <p>{rich(ROAD[r.road as "parallel"])}</p>
        {r.youBring.length > 0 && <p>{person.isSelf ? rich("<b>You bring</b> {traits}.", { traits: traits(r.youBring) }) : rich("<b>{name} brings</b> {traits}.", { name, traits: traits(r.youBring) })}</p>}
        {r.theyBring.length > 0 && <p>{rich("<b>{name} brings</b> {traits}.", { name: them, traits: traits(r.theyBring) })}</p>}
        <button type="button" className="ask" onClick={() => askAnka(person.isSelf ? t("Tell me about me and {name}, born {date}. Full name {full}.", { name: them, date: longDate(other.dob), full: other.fullName }) : t("Tell me about {a} and {name}, born {date}. Full name {full}.", { a: name, name: them, date: longDate(other.dob), full: other.fullName }))}><span>{t("Talk it through with Anka")}</span><ArrowRight size={20} /></button>
      </div>}
      {adding && <PersonForm onClose={() => setAdding(false)} onSaved={(p) => setId(p.id)} stay />}
    </section>
  );
}
