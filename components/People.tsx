"use client";

import { longDate, t } from "@/lib/i18n";
import { Plus } from "@phosphor-icons/react";
import { useState } from "react";
import { LIMITS, hasLatinLetters, parseDate } from "@engine";
import { plain } from "@/lib/input";
import { tap } from "@/lib/device";
import { personDigits } from "@/lib/kolam";
import { activePerson, addPerson, choosePerson, editPerson, errorText, get, nameOf, set, toast, useStore, type Draft, type Person } from "@/lib/store";
import { Kolam } from "./Kolam";
import { Choice, Field, Sheet, onLongPaste } from "./ui";

/** Who we're reading for. Their own kolam is their portrait. */
export function PeopleButton() {
  const person = useStore(activePerson);
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const people = useStore((s) => s.people);
  if (!person) return null;
  return <>
    <button type="button" className="who" onClick={() => setOpen(true)} aria-label={t("Reading for {name}. Change person", { name: nameOf(person) })}><Kolam digits={personDigits(person)} n={3} stroke={0.34} dots={false} /><span>{nameOf(person)}</span></button>
    {open && <Sheet title={t("Who are we reading for?")} onClose={() => setOpen(false)}>
      <div className="people">
        {people.map((p) => <button key={p.id} type="button" aria-pressed={p.id === person.id} className={p.id === person.id ? "on" : ""} onClick={() => { choosePerson(p.id); tap(); setOpen(false); }}><Kolam digits={personDigits(p)} n={3} stroke={0.3} /><span><b>{nameOf(p)}</b><small>{p.isSelf ? t("You") : p.relation || longDate(p.dob)}</small></span></button>)}
        <button type="button" onClick={() => { setOpen(false); setAdding(true); }}><span className="people-add"><Plus size={24} /></span><span><b>{t("Add someone")}</b><small>{t("Partner, parent, child, friend")}</small></span></button>
      </div>
    </Sheet>}
    {adding && <PersonForm onClose={() => setAdding(false)} />}
  </>;
}

export function PersonForm({ person, onClose, onSaved, stay }: { person?: Person; onClose: () => void; onSaved?: (p: Person) => void; stay?: boolean }) {
  const self = person?.isSelf;
  const [d, setD] = useState<Partial<Draft>>(person ?? { tradition: get().people[0]?.tradition ?? "indian" });
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const put = (p: Partial<Draft>) => setD((o) => ({ ...o, ...p }));
  const nameError = !hasLatinLetters(d.fullName ?? "") && t("Write the full name in English letters.");
  const dobError = (!parseDate(d.dob) || d.dob! > get().today) && t("Enter a birth date in the past.");
  async function save() {
    setTried(true);
    if (nameError || dobError || busy) return;
    setBusy(true);
    const body = { fullName: d.fullName!, callName: d.callName ?? "", dob: d.dob!, gender: d.gender, relation: d.relation ?? "", place: d.place ?? "", work: d.work ?? "", relationship: d.relationship ?? "", focus: d.focus ?? "", note: d.note ?? "", tradition: d.tradition!, ...(person ? { memoryOn: person.memoryOn } : {}) };
    try {
      if (person) await editPerson(person.id, body);
      else { const before = get().activeId; const p = await addPerson(body); if (stay) set({ activeId: before }); onSaved?.(p); }
      tap("done"); onClose();
    } catch (e) { toast(errorText(e)); setBusy(false); }
  }
  const text = (k: "callName" | "relation" | "place" | "work" | "relationship", label: string, max: number, hint?: string) => <Field label={label} hint={hint}>{(p) => <input {...p} maxLength={max} autoComplete="off" value={(d[k] as string) ?? ""} onChange={(e) => put({ [k]: plain(e.target.value) })} />}</Field>;
  return (
    <Sheet title={person ? (self ? t("Your details") : nameOf(person)) : t("Add someone")} full onClose={onClose}>
      <form className="stack" noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Field label={t("Full name")} hint={t("As on the birth certificate")} error={tried && nameError}>{(p) => <input {...p} maxLength={LIMITS.name} autoComplete="off" autoCapitalize="words" value={d.fullName ?? ""} onChange={(e) => put({ fullName: plain(e.target.value) })} />}</Field>
        <Field label={t("Birth date")} error={tried && dobError}>{(p) => <input {...p} type="date" max={get().today} min="1900-01-01" value={d.dob ?? ""} onChange={(e) => put({ dob: e.target.value })} />}</Field>
        {text("callName", self ? t("What Anka calls you") : t("What you call them"), LIMITS.callName)}
        {!self && text("relation", t("Who they are to you"), LIMITS.relation, t("Sister, partner, business partner"))}
        <Choice label={t("For the direction number")} value={d.gender ?? "other"} options={[{ value: "female", label: t("Woman") }, { value: "male", label: t("Man") }, { value: "other", label: t("Skip") }]} onChange={(gender) => put({ gender })} />
        {text("work", t("Work or studies"), LIMITS.work)}{text("relationship", t("Relationship"), LIMITS.relationship, t("Single, married, it's complicated"))}{text("place", self ? t("Where you live") : t("Where they live"), LIMITS.place)}
        <Field label={t("Anything Anka should know")} hint={t("Optional")} room={[(d.note ?? "").length, LIMITS.about]}>{(p) => <textarea {...p} rows={3} maxLength={LIMITS.about} onPaste={onLongPaste(LIMITS.about)} value={d.note ?? ""} onChange={(e) => put({ note: e.target.value })} />}</Field>
        {!person && <p className="quiet">{t("Add someone only if they'd be comfortable with it. For a child, you must be their parent or guardian.")}</p>}
        <button type="submit" className="btn" disabled={busy}>{busy ? t("Saving") : t("Save")}</button>
      </form>
    </Sheet>
  );
}
