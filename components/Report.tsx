"use client";

import { m, t } from "@/lib/i18n";
import { useState } from "react";
import { api } from "@/lib/api";
import { errorText, toast } from "@/lib/store";
import { LIMITS } from "@engine";
import { Choice, Field, Sheet, onLongPaste } from "./ui";

const REASONS = [{ value: "wrong", label: m("Wrong or misleading") }, { value: "harmful", label: m("Harmful") }, { value: "offensive", label: m("Offensive") }, { value: "private", label: m("Too personal") }, { value: "other", label: m("Something else") }] as const;

export function ReportSheet({ messageId, readingId, onClose }: { messageId?: string; readingId?: string; onClose: () => void }) {
  const [reason, setReason] = useState<(typeof REASONS)[number]["value"]>();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true);
    try { await api("/api/reports", "POST", { messageId, readingId, reason, note }); toast(t("Thank you. We'll look at it.")); onClose(); } catch (e) { toast(errorText(e)); setBusy(false); }
  }
  return (
    <Sheet title={t("Report this")} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <Choice label={t("What's wrong with it?")} value={reason} options={REASONS.map((x) => ({ value: x.value, label: t(x.label) }))} onChange={setReason} />
        <Field label={t("Anything to add?")} hint={t("Optional. Our team will look at this message and your note.")} room={[note.length, LIMITS.feedback]}>{(p) => <textarea {...p} rows={3} maxLength={LIMITS.feedback} onPaste={onLongPaste(LIMITS.feedback)} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
        <button type="submit" className="btn" disabled={!reason || busy}>{busy ? t("Sending") : t("Send report")}</button>
      </form>
    </Sheet>
  );
}
