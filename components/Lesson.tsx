"use client";

import { t } from "@/lib/i18n";
import { Pause, Play, Question } from "@phosphor-icons/react";
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "motion/react";
import { useEffect, useId, useState, type ReactNode } from "react";
import { tap } from "@/lib/device";
import { Sheet } from "./ui";
import { Thread } from "./Thread";

export type Step = { say: string; show: ReactNode };

/** The small "?" beside a heading. Opens a looping demonstration of how that section works. */
export function Lesson({ title, steps }: { title: string; steps: () => Step[] }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="icon why" aria-label={t("How it works: {title}", { title })} onClick={() => { setOpen(true); tap(); }}><Question size={21} /></button>
    {open && <Sheet title={title} onClose={() => setOpen(false)}><Player steps={steps()} /></Sheet>}
  </>;
}

const HOLD = 3400;
function Player({ steps }: { steps: Step[] }) {
  const still = useReducedMotion();
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(!still);
  const id = useId();
  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => setAt((i) => (i + 1) % steps.length), HOLD + steps[at].say.length * 22);
    return () => clearTimeout(t);
  }, [at, playing, steps]);
  const step = steps[at];
  return (
    <div className="lesson">
      <LayoutGroup id={id}><div className="stage" aria-hidden>{step.show}</div></LayoutGroup>
      <div className="lesson-say" aria-live="polite">
        <AnimatePresence mode="wait" initial={false}>
          <motion.p key={at} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.22 }}>{step.say}</motion.p>
        </AnimatePresence>
      </div>
      <div className="lesson-bar">
        <div className="lesson-dots" role="group" aria-label={t("Steps")} style={{ gridTemplateColumns: `repeat(${steps.length}, 1fr)` }}>
          <Thread count={steps.length} index={at} line={8} loop={{ rx: 13, ry: 11 }} />
          {steps.map((_, i) => <button key={i} type="button" aria-label={t("Step {n} of {total}", { n: i + 1, total: steps.length })} aria-current={i === at} onClick={() => { setAt(i); setPlaying(false); tap(); }}><i /></button>)}
        </div>
        <button type="button" className="icon" aria-label={playing ? t("Pause") : t("Play")} onClick={() => setPlaying((p) => !p)}>{playing ? <Pause size={22} weight="fill" /> : <Play size={22} weight="fill" />}</button>
      </div>
    </div>
  );
}
const spring = { type: "spring", stiffness: 170, damping: 22, mass: 0.9 } as const;

/** A digit or letter that keeps its identity between steps, so it travels instead of blinking. */
export function Tok({ id, children, tone = "plain", small, i = 0 }: { id: string; children: ReactNode; tone?: "plain" | "on" | "ghost" | "good" | "hard"; small?: ReactNode; i?: number }) {
  return (
    <motion.span layoutId={id} layout className={`tok tok-${tone}`} initial={{ opacity: 0, scale: 0.4 }} animate={{ opacity: 1, scale: 1 }} transition={{ ...spring, delay: i * 0.05, layout: { ...spring, delay: i * 0.05 } }}>
      {children}{small !== undefined && <small>{small}</small>}
    </motion.span>
  );
}
export const Row = ({ children, gap }: { children: ReactNode; gap?: boolean }) => <div className={`toks ${gap ? "toks-gap" : ""}`}>{children}</div>;
export const Sign = ({ children }: { children: ReactNode }) => <motion.span className="sign" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.3 }}>{children}</motion.span>;
export const Note = ({ children, i = 0 }: { children: ReactNode; i?: number }) => <motion.span className="note" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.35 + i * 0.18 }}>{children}</motion.span>;
