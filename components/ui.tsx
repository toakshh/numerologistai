"use client";

import { t } from "@/lib/i18n";
import { X } from "@phosphor-icons/react";
import { useReducedMotion } from "motion/react";
import { useCallback, useEffect, useId, useRef, useState, type ClipboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { onBack } from "@/lib/device";
import { toast, useStore } from "@/lib/store";
import { Kolam } from "./Kolam";

/** A layer over the app: a sheet from below, or a full page. Closes with Back, Escape or the button. */
export function Sheet({ title, children, onClose, full = false, bare = false }: { title: string; children: ReactNode; onClose: () => void; full?: boolean; bare?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [leaving, setLeaving] = useState(false);
  const gone = useRef(onClose);
  gone.current = onClose;
  const id = useId();
  const close = useCallback(() => {
    setLeaving(true);
    setTimeout(() => gone.current(), matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 220);
  }, []);
  useEffect(() => {
    const el = ref.current!;
    if (!el.open) el.showModal();
    const off = onBack(close);
    return () => { off(); el.close(); };
  }, [close]);
  // Rendered at the page root, so the screen it was opened from can't colour it.
  return createPortal(
    <dialog ref={ref} className={`sheet ${full ? "sheet-full" : ""} ${leaving ? "leaving" : ""}`} aria-labelledby={id} onCancel={(e) => { if (e.target !== e.currentTarget) return; /* backing out of the camera also says "cancel" */ e.preventDefault(); close(); }} onClick={(e) => { e.stopPropagation(); if (e.target === ref.current) close(); }} onSubmit={(e) => e.stopPropagation()}>
      <div className="sheet-body">
        <header className={`sheet-top ${bare ? "sheet-bare" : ""}`}>
          <h2 id={id}>{title}</h2>
          <button type="button" className="icon" onClick={close} aria-label={t("Close")}><X size={22} /></button>
        </header>
        <div className="sheet-scroll">{children}</div>
      </div>
    </dialog>,
    document.body,
  );
}

/** How much room is left. Quiet until it matters. */
export function Room({ used, max }: { used: number; max: number }) {
  if (used < max * 0.8) return null;
  return <p className={`room ${used >= max ? "room-full" : ""}`} aria-live="polite">{used >= max ? t("That's the most that fits: {max} characters.", { max }) : t("{n} characters left", { n: max - used })}</p>;
}
/** Says so when pasted text is longer than the box allows, instead of quietly cutting it. */
export const onLongPaste = (max: number) => (e: ClipboardEvent<HTMLTextAreaElement | HTMLInputElement>) => {
  const el = e.currentTarget, over = el.value.length - ((el.selectionEnd ?? 0) - (el.selectionStart ?? 0)) + e.clipboardData.getData("text").length - max;
  if (over > 0) toast(t("That was too long to fit, so the end was left out."));
};

export function Field({ label, hint, error, room, children }: { label: string; hint?: string; error?: string | false; room?: [used: number, max: number]; children: (p: { id: string; "aria-describedby"?: string; "aria-invalid"?: true }) => ReactNode }) {
  const id = useId();
  const note = error || hint;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({ id, ...(note ? { "aria-describedby": `${id}-n` } : {}), ...(error ? { "aria-invalid": true as const } : {}) })}
      {room && <Room used={room[0]} max={room[1]} />}
      {note && <p id={`${id}-n`} className={error ? "field-error" : "field-hint"} role={error ? "alert" : undefined}>{note}</p>}
    </div>
  );
}

export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T | undefined; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const name = useId();
  return (
    <fieldset className="choice">
      <legend>{label}</legend>
      <div>{options.map((o) => (
        <label key={o.value} className={value === o.value ? "on" : ""}><input type="radio" name={name} checked={value === o.value} onChange={() => onChange(o.value)} />{o.label}</label>
      ))}</div>
    </fieldset>
  );
}

export function Switch({ label, hint, on, onChange, disabled }: { label: string; hint?: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="switch" disabled={disabled} onClick={() => onChange(!on)}>
      <span><b>{label}</b>{hint && <small>{hint}</small>}</span><i aria-hidden />
    </button>
  );
}

/** Anka thinking: a small kolam, drawn over and over. */
export function Thinking({ label }: { label?: string }) {
  const [turn, setTurn] = useState(0);
  const still = useReducedMotion();
  return <div className="thinking" role="status" aria-label={label ?? t("Anka is reading your numbers")}><Kolam key={turn} digits={[turn, 3, 7]} n={3} stroke={0.3} draw={still ? 0 : 1700} onDone={() => !still && setTimeout(() => setTurn((t) => (t + 1) % 90), 260)} /></div>;
}

export function Toast() {
  const t = useStore((s) => s.toast);
  const [shown, setShown] = useState(t);
  useEffect(() => { setShown(t); const id = setTimeout(() => setShown(null), 3600); return () => clearTimeout(id); }, [t]);
  return <div className="toast" role="status" aria-live="polite">{shown && <p key={shown.key}>{shown.text}</p>}</div>;
}
