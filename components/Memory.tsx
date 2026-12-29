"use client";

import { t } from "@/lib/i18n";
import { PencilSimple, Trash } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { editPerson, errorText, nameOf, toast, type Person } from "@/lib/store";
import { LIMITS } from "@engine";
import { Sheet, Switch, Thinking, onLongPaste } from "./ui";

type Note = { id: string; text: string; at: number };

export function MemorySheet({ person, onClose }: { person: Person; onClose: () => void }) {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [edit, setEdit] = useState<Note | null>(null);
  const [error, setError] = useState("");
  const [on, setOn] = useState(person.memoryOn);
  const load = () => { setError(""); api<{ memories: Note[] }>(`/api/people/${person.id}/memories`).then((r) => setNotes(r.memories)).catch((e) => setError(errorText(e))); };
  useEffect(load, [person.id]);

  async function toggle(next: boolean) {
    setOn(next);
    try { await editPerson(person.id, { memoryOn: next }); if (!next) setNotes([]); } catch (e) { setOn(!next); toast(errorText(e)); }
  }
  async function save() {
    try { const { text } = await api<{ text: string }>(`/api/memories/${edit!.id}`, "PATCH", { text: edit!.text }); setNotes((n) => n!.map((x) => (x.id === edit!.id ? { ...x, text } : x))); setEdit(null); } catch (e) { toast(errorText(e)); }
  }
  async function drop(id: string) {
    const before = notes;
    setNotes((n) => n!.filter((x) => x.id !== id));
    try { await api(`/api/memories/${id}`, "DELETE"); } catch (e) { setNotes(before); toast(errorText(e)); }
  }
  return (
    <Sheet title={t("What Anka remembers")} full onClose={onClose}>
      <div className="stack">
        <p className="quiet">{person.isSelf ? t("Small notes from your conversations. They're how she picks up where you left off.") : t("Small notes from your conversations about {name}.", { name: nameOf(person) })}{" "}</p>
        {error ? <div className="empty"><p>{error}</p><button type="button" className="btn" onClick={load}>{t("Try again")}</button></div>
          : !notes ? <Thinking label={t("Opening notes")} />
          : notes.length === 0 ? <div className="empty"><p>{on ? t("Nothing yet. As you talk, the things worth remembering will appear here.") : t("Memory is off, so Anka meets you fresh every time.")}</p></div>
          : <ul className="notes">{notes.map((n) => <li key={n.id}>{edit?.id === n.id
            ? <form onSubmit={(e) => { e.preventDefault(); save(); }}><textarea aria-label={t("Edit note")} autoFocus rows={3} maxLength={LIMITS.memory} onPaste={onLongPaste(LIMITS.memory)} value={edit.text} onChange={(e) => setEdit({ ...n, text: e.target.value })} /><div><button className="btn btn-small" type="submit">{t("Save")}</button><button className="btn btn-small btn-quiet" type="button" onClick={() => setEdit(null)}>{t("Cancel")}</button></div></form>
            : <><p>{n.text}</p><button type="button" className="icon" aria-label={`${t("Edit")}: ${n.text}`} onClick={() => setEdit(n)}><PencilSimple size={19} /></button><button type="button" className="icon" aria-label={`${t("Forget")}: ${n.text}`} onClick={() => drop(n.id)}><Trash size={19} /></button></>}</li>)}</ul>}
        <Switch label={t("Let Anka remember")} hint={t("Turning this off erases these notes.")} on={on} onChange={toggle} />
      </div>
    </Sheet>
  );
}
