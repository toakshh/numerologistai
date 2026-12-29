"use client";

import { listOf, m, t } from "@/lib/i18n";
import { ArrowLeft, ArrowRight } from "@phosphor-icons/react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { CHALDEAN, LIMITS, LORE, NUMBER_INFO, P, ageOn, firstWords, hasLatinLetters, nameParts, parseDate } from "@engine";
import { onBack, systemBars, tap } from "@/lib/device";
import { plain } from "@/lib/input";
import { personDigits } from "@/lib/kolam";
import { begin, chartOf, errorText, set, useStore, type Draft, type Tradition } from "@/lib/store";
import { Room, onLongPaste } from "./ui";
import { googleReady } from "@/lib/google";
import { AuthSheet, GoogleButton } from "./Account";
import { useTerms } from "./Terms";
import { Kolam } from "./Kolam";
import { LanguageButton } from "./Language";
import { NineDots } from "./NineDots";
import { LegalLink } from "./Legal";

const STEPS = ["hello", "name", "call", "born", "tradition", "life", "meet"] as const;
type Step = (typeof STEPS)[number];
const FOCUS = [m("Work"), m("Money"), m("Love"), m("Family"), m("Studies"), m("Health")];

export function Onboarding() {
  const today = useStore((s) => s.today);
  const [step, setStep] = useState<Step>("hello");
  const [d, setD] = useState({ fullName: "", callName: "", day: "", month: "", year: "", tradition: "indian" as Tradition, gender: undefined as Draft["gender"], focus: "", note: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [signIn, setSignIn] = useState(false);
  const [struck, setStruck] = useState<{ n: number; key: number }>();
  const still = useReducedMotion();
  const at = STEPS.indexOf(step);
  const put = (patch: Partial<typeof d>) => { setD((o) => ({ ...o, ...patch })); setError(""); };

  useEffect(() => { systemBars(true, true); }, []);
  const back = () => { setError(""); setStep(STEPS[Math.max(0, at - 1)]); };
  useEffect(() => (at > 0 ? onBack(back) : undefined)); // eslint-disable-line react-hooks/exhaustive-deps

  const dob = d.year.length === 4 && d.month && d.day ? `${d.year}-${d.month.padStart(2, "0")}-${d.day.padStart(2, "0")}` : "";
  const counts = useMemo(() => {
    const c: Record<number, number> = {};
    const add = (n: number) => { if (n) c[n] = (c[n] ?? 0) + 1; };
    if (at <= 2) [...nameParts(d.fullName).join("")].forEach((l) => add(CHALDEAN[l as keyof typeof CHALDEAN]));
    else [...(d.day + d.month + d.year)].forEach((n) => add(Number(n)));
    return c;
  }, [at, d.fullName, d.day, d.month, d.year]);

  const strike = (n: number) => { if (n) { setStruck({ n, key: Date.now() }); tap("light"); } };
  const draft: Draft | null = parseDate(dob) && hasLatinLetters(d.fullName) ? { fullName: d.fullName.trim(), callName: d.callName.trim() || undefined, dob, tradition: d.tradition, gender: d.gender, focus: d.focus || undefined, note: d.note.trim() || undefined } : null;

  function next() {
    setError("");
    if (step === "name") {
      if (!hasLatinLetters(d.fullName)) return setError(d.fullName.trim() ? t("Write it in English letters, so each one can be counted.") : t("Your name is where the counting starts."));
      if (!d.callName) put({ callName: d.fullName.trim().split(/\s+/)[0] });
    }
    if (step === "born") {
      if (!parseDate(dob) || Number(d.year) < 1900) return setError(t("That date doesn't exist. Check the day, month and year."));
      if (dob > today) return setError(t("That date hasn't happened yet."));
      if (ageOn(dob, today) < 18) return setError(t("Numerologist AI is for adults. Come back when you're 18."));
    }
    setStep(STEPS[at + 1]);
    tap();
  }

  async function finish() {
    if (!draft || busy) return;
    setBusy(true); setError("");
    try { await begin({ ...draft, isSelf: true }); tap("done"); set({ tab: "anka" }); } catch (e) { setError(errorText(e)); setBusy(false); }
  }

  const move = still ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } } : { initial: { opacity: 0, x: 36 }, animate: { opacity: 1, x: 0 }, exit: { opacity: 0, x: -28 } };
  if (step === "meet" && draft) return <Meet draft={draft} onBack={back} onGo={finish} busy={busy} error={error} />;

  return (
    <main className="welcome">
      {at > 0 && <button type="button" className="icon welcome-back" onClick={back} aria-label={t("Back")}><ArrowLeft size={24} /></button>}
      <div className="welcome-art">
        {step === "hello" ? <Kolam digits={[1, 9, 7, 3]} n={5} draw={4200} delay={300} live /> : <NineDots counts={counts} progress={at / 5} struck={struck} />}
      </div>
      <form className="welcome-form" onSubmit={(e) => { e.preventDefault(); next(); }} noValidate>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={step} className="welcome-step" {...move} transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}>
            {step === "hello" && <>
              <LanguageButton />
              <h1>{t("I'm Anka. I read numbers, and I remember what you tell me.")}</h1>
              <p>{t("Anka is an AI. Her readings are for reflection, not a promise about the future.")}</p>
            </>}
            {step === "name" && <>
              <h1><label htmlFor="w-name">{t("What is your full name?")}</label></h1>
              <p id="w-name-h">{t("The one on your birth certificate. Every letter has a number.")}</p>
              <input id="w-name" className="ink" autoFocus autoComplete="name" autoCapitalize="words" spellCheck={false} maxLength={LIMITS.name} value={d.fullName} aria-describedby="w-name-h" aria-invalid={Boolean(error)}
                onChange={(e) => { const v = e.target.value; const l = nameParts(v).join("").at(-1); if (v.length > d.fullName.length && l) strike(CHALDEAN[l as keyof typeof CHALDEAN]); put({ fullName: v, callName: "" }); }} />
            </>}
            {step === "call" && <>
              <h1><label htmlFor="w-call">{t("And what should I call you?")}</label></h1>
              <p id="w-call-h">{t("The name people use when they're happy to see you.")}</p>
              <input id="w-call" className="ink" autoFocus autoComplete="nickname" autoCapitalize="words" spellCheck={false} maxLength={LIMITS.callName} value={d.callName} aria-describedby="w-call-h" onChange={(e) => put({ callName: plain(e.target.value) })} />
            </>}
            {step === "born" && <Born d={d} put={put} strike={strike} invalid={Boolean(error)} />}
            {step === "tradition" && draft && <TraditionStep draft={draft} value={d.tradition} onChange={(tradition) => { put({ tradition }); tap(); }} />}
            {step === "life" && <>
              <h1>{t("What's on your mind these days?")}</h1>
              <div className="pills" role="radiogroup" aria-label={t("What's on your mind")}>
                {FOCUS.map((f) => <button key={f} type="button" role="radio" aria-checked={d.focus === f} className={d.focus === f ? "on" : ""} onClick={() => { put({ focus: d.focus === f ? "" : f }); tap(); }}>{t(f)}</button>)}
              </div>
              <label htmlFor="w-note" className="small-label">{t("Anything I should know about you?")}{" "}<span>{t("Optional")}</span></label>
              <textarea id="w-note" className="ink-box" rows={2} maxLength={LIMITS.about} onPaste={onLongPaste(LIMITS.about)} value={d.note} onChange={(e) => put({ note: e.target.value })} placeholder={t("What you do, who is at home, what you're waiting for")} />
              <Room used={d.note.length} max={LIMITS.about} />
              {d.tradition === "indian" && <fieldset className="welcome-gender"><legend>{t("For your direction number, which tradition counts differently for women and men")}</legend>
                {([["female", t("Woman")], ["male", t("Man")], [undefined, t("Skip")]] as const).map(([v, l]) => <label key={l} className={d.gender === v ? "on" : ""}><input type="radio" name="g" checked={d.gender === v} onChange={() => put({ gender: v })} />{l}</label>)}
              </fieldset>}
            </>}
            {error && <p className="welcome-error" role="alert">{error}</p>}
          </motion.div>
        </AnimatePresence>
        <div className="welcome-go">
          <button type="submit" className="btn btn-light">{step === "hello" ? t("Begin") : step === "life" ? t("Show me my numbers") : t("Continue")}<ArrowRight size={20} weight="bold" /></button>
          {step === "hello" && <button type="button" className="btn-text" onClick={() => setSignIn(true)}>{t("I have an account")}</button>}
        </div>
      </form>
      {signIn && <AuthSheet onClose={() => setSignIn(false)} />}
    </main>
  );
}

type Birth = { day: string; month: string; year: string };
function Born({ d, put, strike, invalid }: { d: Birth; put: (p: Partial<Birth>) => void; strike: (n: number) => void; invalid: boolean }) {
  const refs = [useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null)];
  const part = (i: number, key: keyof Birth, label: string, hint: string, max: number, auto: string) => (
    <div className={`born-${key}`}>
      <label htmlFor={`w-${key}`}>{label}</label>
      <input id={`w-${key}`} ref={refs[i]} className="ink" inputMode="numeric" autoComplete={auto} autoFocus={i === 0} placeholder={hint} value={d[key]} aria-invalid={invalid}
        onKeyDown={(e) => { if (e.key === "Backspace" && !d[key] && i > 0) refs[i - 1].current?.focus(); }}
        onChange={(e) => {
          const typed = e.target.value.replace(/\D/g, "");
          const v = typed.slice(0, max), rest = typed.slice(max);
          if (v.length > d[key].length) strike(Number(v.at(-1)));
          // A whole date pasted or autofilled into one box spreads across all three.
          if (rest && i === 0) { put({ day: v, month: rest.slice(0, 2), year: rest.slice(2, 6) }); refs[2].current?.focus(); return; }
          put({ [key]: v });
          // A first digit that can't start a two-digit day or month is already complete.
          if (i < 2 && (v.length === max || (v.length === 1 && Number(v) > (i === 0 ? 3 : 1)))) refs[i + 1].current?.focus();
        }} />
    </div>
  );
  return <>
    <h1 id="w-born">{t("When were you born?")}</h1>
    <p>{t("This is the part that never changes.")}</p>
    <div className="born" role="group" aria-labelledby="w-born">
      {part(0, "day", t("Day"), "DD", 2, "bday-day")}{part(1, "month", t("Month"), "MM", 2, "bday-month")}{part(2, "year", t("Year"), "YYYY", 4, "bday-year")}
    </div>
  </>;
}

function TraditionStep({ draft, value, onChange }: { draft: Draft; value: Tradition; onChange: (t: Tradition) => void }) {
  const c = chartOf(draft);
  const options = [
    { id: "indian" as const, name: t("Indian"), nums: [c.indian.mulank.value, c.indian.bhagyank.value], line: t("Mulank and Bhagyank: {planets}", { planets: listOf([...new Set([c.indian.mulank.value, c.indian.bhagyank.value])].map((n) => t(LORE[n as 1].planet))) }) },
    { id: "western" as const, name: t("Western"), nums: [c.western.lifePath.value, c.western.soulUrge.value], line: t("Life Path and Soul Urge, from Pythagoras") },
  ];
  return <>
    <h1>{t("Two traditions. Which one is yours?")}</h1>
    <div className="traditions" role="radiogroup" aria-label={t("Tradition")}>
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} className={value === o.id ? "on" : ""} onClick={() => onChange(o.id)}>
          <span className="traditions-nums" aria-hidden>{o.nums.map((n, i) => <b key={i}>{n}</b>)}</span>
          <span><strong>{o.name}</strong><small>{o.line}</small></span>
        </button>
      ))}
    </div>
    <p>{t("You can change this later. I know both.")}</p>
  </>;
}

function Meet({ draft, onBack: back, onGo, busy, error }: { draft: Draft; onBack: () => void; onGo: () => void; busy: boolean; error: string }) {
  const chart = chartOf(draft);
  const w = firstWords(draft, chart);
  const [a, b] = chart.lead;
  const still = useReducedMotion();
  const [ready, setReady] = useState(false);
  const google = googleReady(useStore((s) => s.signIn));
  const guests = useStore((s) => s.guestsAllowed);
  const [trouble, setTrouble] = useState("");
  const [help, setHelp] = useState(false);
  const { tick, agreed } = useTerms();
  const go = () => { if (agreed()) onGo(); };
  const line = (i: number) => ({ initial: still ? false : { opacity: 0, y: 14, filter: "blur(6px)" }, animate: ready || still ? { opacity: 1, y: 0, filter: "blur(0px)" } : {}, transition: { duration: 0.7, delay: i * 0.55, ease: [0.16, 1, 0.3, 1] as const } });
  return (
    <main className="welcome meet">
      <button type="button" className="icon welcome-back" onClick={back} aria-label={t("Back")}><ArrowLeft size={24} /></button>
      <div className="meet-art"><Kolam digits={personDigits(draft)} n={5} draw={3400} delay={250} live onDone={() => { setReady(true); tap("done"); }} label={t("{name}'s kolam, one unbroken line drawn from their name and birth date", { name: w.call })} /></div>
      <div className="meet-words">
        <motion.h1 {...line(0)}>{t("{name}, this is yours. One line, no breaks.", { name: w.call })}</motion.h1>
        <motion.p {...line(1)}><b>{t(NUMBER_INFO[a.key as "mulank"].label)} {a.value}.</b> {t(P.wants(a.value))}</motion.p>
        <motion.p {...line(2)}>{a.value === b.value ? t(P.catch(a.value)) : <><b>{t(NUMBER_INFO[b.key as "mulank"].label)} {b.value}.</b> {t(P.asks(b.value))}</>}</motion.p>
      </div>
      <div className="welcome-go">
        {tick}
        {(error || trouble) && <p className="welcome-error" role="alert">{error || trouble}</p>}
        {google ? <>
          <GoogleButton agreed={agreed} onDone={onGo} onError={setTrouble} />
          {guests && <button type="button" className="btn-text" onClick={go} disabled={busy}>{busy ? t("Opening") : t("Continue without an account")}</button>}
          <button type="button" className="auth-small" onClick={() => setHelp(true)}>{t("Trouble signing in?")}</button>
        </> : <button type="button" className="btn btn-light" onClick={go} disabled={busy} aria-busy={busy}>{busy ? t("Opening") : t("Talk to Anka")}<ArrowRight size={20} weight="bold" /></button>}
      </div>
      {help && <AuthSheet at="trouble" onClose={() => setHelp(false)} />}
    </main>
  );
}
