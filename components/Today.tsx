"use client";

import { ArrowRight, CaretRight, LockSimple } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { LORE, NUMBER_INFO, dayReading, parseDate, weekAround } from "@engine";
import { api } from "@/lib/api";
import { tap } from "@/lib/device";
import { dayMonth, longDate, monthOf, t, weekdayOf } from "@/lib/i18n";
import { personDigits } from "@/lib/kolam";
import { activePerson, askAnka, chartOf, nameOf, useStore, type Topic } from "@/lib/store";
import { Kolam } from "./Kolam";
import { Lesson } from "./Lesson";
import { BellButton, PushAsk } from "./Inbox";
import { dayLesson, luckyLesson } from "./lessons";
import { PeopleButton } from "./People";
import { ReadingPage } from "./Reading";
import { Thread } from "./Thread";

export function Today() {
  const person = useStore(activePerson)!;
  const today = useStore((s) => s.today);
  const topics = useStore((s) => s.topics);
  const guest = useStore((s) => s.user?.guest);
  const [date, setDate] = useState(today);
  const [topic, setTopic] = useState<Topic | null>(null);
  const [asks, setAsks] = useState<string[]>([]);
  useEffect(() => setDate(today), [today]);
  useEffect(() => { api<{ asks: string[] }>(`/api/people/${person.id}/thread`).then((r) => setAsks(r.asks)).catch(() => {}); }, [person.id]);

  const chart = chartOf(person);
  const day = useMemo(() => dayReading(person, date), [person, date]);
  const week = useMemo(() => weekAround(today), [today]);
  const digits = useMemo(() => [...personDigits(person), ...date.replace(/\D/g, "")].map(Number), [person, date]);
  const name = nameOf(person), self = person.isSelf, isToday = date === today;
  const l = chart.lucky;
  const questions = asks.length ? asks : self
    ? [t("When does my golden period start?"), t("What am I not seeing about myself?"), t("What should I do with {month}?", { month: monthOf(today) })]
    : [t("What drives {name}?", { name }), t("How do {name} and I fit?", { name })];

  return (
    <div className="scroll">
      <section className="field">
        <header className="field-top">
          <h1>{isToday && day.isBirthday ? t("Happy birthday, {name}", { name }) : isToday ? t("Today") : weekdayOf(date)}<small>{dayMonth(date)}</small></h1>
          <div className="field-tools"><BellButton /><PeopleButton /></div>
        </header>
        <div className="field-art">
          <AnimatePresence initial={false}>
            <motion.div key={date} initial={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
              <Kolam digits={digits} n={5} draw={1900} live label={t("The kolam for {date}, one unbroken line", { date: longDate(date) })} />
            </motion.div>
          </AnimatePresence>
        </div>
        <div className="field-say">
          <AnimatePresence mode="wait" initial={false}>
            <motion.p key={date} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}>{t(day.line)}</motion.p>
          </AnimatePresence>
          <span className="field-day">{self ? t("For you, a {d} day in a {m} month", { d: day.day, m: day.month }) : t("For {name}, a {d} day in a {m} month", { name, d: day.day, m: day.month })}<Lesson title={t("Your day, and its drawing")} steps={() => dayLesson(person, date, day)} /></span>
        </div>
        <div className="week" role="radiogroup" aria-label={t("Day")}>
          <Thread count={7} index={week.indexOf(date)} line={8} loop={{ rx: 20, ry: 25 }} />
          {week.map((d) => (
            <button key={d} type="button" role="radio" aria-checked={d === date} aria-label={`${weekdayOf(d)}, ${longDate(d)}`} onClick={() => { if (d !== date) { setDate(d); tap(); } }}>
              <small>{weekdayOf(d, "narrow")}</small><b>{parseDate(d)!.d}</b>
            </button>
          ))}
        </div>
      </section>

      <PushAsk />

      <section className="block asks">
        <h2>{t("Ask Anka")}</h2>
        {questions.map((q) => <button key={q} type="button" className="ask" onClick={() => { tap(); askAnka(q); }}><span>{q}</span><ArrowRight size={20} /></button>)}
      </section>

      <section className="block lean">
        <div><h3>{t("Lean into")}</h3><p>{t(day.lean)}</p></div>
        <div><h3>{t("Go easy on")}</h3><p>{t(day.ease)}</p></div>
      </section>

      <section className="block span">
        <h2>{t("The longer view")}</h2>
        <p><b>{monthOf(date)}</b> {t(day.monthLine)}</p>
        <p><b>{parseDate(date)!.y}</b> {t(day.yearLine)}</p>
      </section>

      <section className="block carry">
        <div className="head"><h2>{self ? t("Carry with you") : t("Carry with {name}", { name })}</h2><Lesson title={t("Where these come from")} steps={() => luckyLesson(person, chart)} /></div>
        <dl>
          <div><dt>{t("Colour")}</dt><dd><i className={`swatch sw-${l.colours[0].replace(/ /g, "-")}`} aria-hidden />{t(l.colours[0][0].toUpperCase() + l.colours[0].slice(1))}</dd></div>
          <div><dt>{t("Numbers")}</dt><dd>{l.numbers.slice(0, 3).join(", ")}</dd></div>
          <div><dt>{t("Best day")}</dt><dd>{t(l.day)}</dd></div>
          <div><dt>{t("Face")}</dt><dd>{t(l.direction)}</dd></div>
        </dl>
        <p className="quiet">{t("From {label} {n}, {planet}.", { label: t(NUMBER_INFO[chart.lead[0].key as "mulank"].label), n: chart.lead[0].value, planet: t(chart.tradition === "indian" ? LORE[l.from as 1].planet : LORE[l.from as 1].westPlanet) })}</p>
      </section>

      {topics.length > 0 && <section className="block readings">
        <h2>{t("Sit down with a reading")}</h2>
        <p className="quiet">{self ? t("Longer, written for you, yours to keep.") : t("Longer, written about {name}, yours to keep.", { name })}</p>
        <TopicList topics={topics} guest={Boolean(guest)} digits={personDigits(person)} onOpen={setTopic} />
      </section>}
      {topic && <ReadingPage topic={topic} person={person} onClose={() => setTopic(null)} />}
    </div>
  );
}

function TopicList({ topics, guest, digits, onOpen }: { topics: Topic[]; guest: boolean; digits: number[]; onOpen: (t: Topic) => void }) {
  const [first, ...rest] = topics;
  return <>
    <button type="button" className="topic-first" onClick={() => onOpen(first)}>
      <Kolam digits={digits} n={4} stroke={0.16} />
      <span><b>{t(first.title)}</b><small>{t(first.line)}</small></span>
    </button>
    <ul className="topics">{rest.map((x) => (
      <li key={x.id}><button type="button" onClick={() => onOpen(x)} disabled={x.access === "soon"}>
        <span><b>{t(x.title)}</b><small>{x.access === "soon" ? t("Not open yet") : x.access === "members" && guest ? t("With a free account") : t(x.line)}</small></span>
        {x.access === "soon" || (x.access === "members" && guest) ? <LockSimple size={18} /> : <CaretRight size={18} />}
      </button></li>
    ))}</ul>
  </>;
}
