"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { m, t } from "@/lib/i18n";
import { errorText, toast } from "@/lib/store";
import { LIMITS } from "@engine";
import { Field, Sheet, onLongPaste } from "./ui";

const GOOD = [["true", m("It felt true")], ["timing", m("The timing was clear")], ["kind", m("The way she said it")], ["useful", m("I can use it")], ["other", m("Something else")]] as const;
const OFF = [["not-me", m("Doesn't sound like me")], ["vague", m("Too vague")], ["wrong-number", m("A number or date is wrong")], ["too-long", m("Too long")], ["tone", m("The way she said it")], ["language", m("The language is off")], ["other", m("Something else")]] as const;

/** Asks why, after someone says a reply was right or off. Or takes a general note about the app. */
export function FeedbackSheet({ messageId, readingId, value: given, onClose }: { messageId?: string; readingId?: string; value?: 1 | -1; onClose: () => void }) {
  const [value, setValue] = useState<1 | -1>(given ?? 1);
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const about = messageId || readingId;
  async function send() {
    setBusy(true);
    try { await api("/api/feedback", "POST", { messageId, readingId, value, reasons: picked, note }); toast(t("Thank you. That helps Anka improve.")); onClose(); } catch (e) { toast(errorText(e)); setBusy(false); }
  }
  return (
    <Sheet title={!about ? t("Tell us what you think") : value > 0 ? t("What felt right?") : t("What felt off?")} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); send(); }}>
        {!about && <div className="pills" role="radiogroup" aria-label={t("Tell us what you think")}>{([[1, m("Something I like")], [-1, m("Something went wrong")]] as const).map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? "on" : ""} onClick={() => { setValue(v); setPicked([]); }}>{t(l)}</button>)}</div>}
        {about && <div className="pills">{(value > 0 ? GOOD : OFF).map(([id, l]) => <button key={id} type="button" aria-pressed={picked.includes(id)} className={picked.includes(id) ? "on" : ""} onClick={() => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))}>{t(l)}</button>)}</div>}
        <Field label={t("In your own words")} hint={about ? t("Optional. Our team sees this reply, your question and your note.") : undefined} room={[note.length, LIMITS.feedback]}>{(p) => <textarea {...p} rows={3} maxLength={LIMITS.feedback} onPaste={onLongPaste(LIMITS.feedback)} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
        <button type="submit" className="btn" disabled={busy || (!note.trim() && !picked.length)}>{busy ? t("Sending") : t("Send")}</button>
      </form>
    </Sheet>
  );
}
