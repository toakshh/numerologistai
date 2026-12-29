"use client";

import { longDate, t } from "@/lib/i18n";
import { CaretRight, PencilSimple } from "@phosphor-icons/react";
import { useState } from "react";
import { api } from "@/lib/api";
import { isNative, share } from "@/lib/device";
import { personDigits } from "@/lib/kolam";
import { editPerson, errorText, logout, nameOf, removePerson, selfPerson, setTheme, toast, useStore, type Person, type Theme, type Tradition } from "@/lib/store";
import { AuthSheet, DeleteSheet } from "./Account";
import { ConfirmRow } from "./Chat";
import { Kolam } from "./Kolam";
import { FeedbackSheet } from "./Feedback";
import { PushSwitch } from "./Inbox";
import { LanguageButton } from "./Language";
import { LegalLink } from "./Legal";
import { MemorySheet } from "./Memory";
import { PersonForm } from "./People";
import { Choice, Sheet } from "./ui";

export function You() {
  const me = useStore((s) => selfPerson(s));
  const people = useStore((s) => s.people);
  const user = useStore((s) => s.user);
  const left = useStore((s) => s.left);
  const theme = useStore((s) => s.theme);
  const [sheet, setSheet] = useState<null | "edit" | "add" | "memory" | "signin" | "delete" | "feedback" | Person>(null);
  const close = () => setSheet(null);
  if (!me || !user) return null;

  async function tradition(t: Tradition) {
    try { await Promise.all(people.map((p) => editPerson(p.id, { tradition: t }))); } catch (e) { toast(errorText(e)); }
  }
  async function exportAll() {
    try {
      const text = JSON.stringify(await api("/api/me/export"), null, 2);
      if (isNative) return void share(text);
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      Object.assign(document.createElement("a"), { href: url, download: "numerologist-ai.json" }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { toast(errorText(e)); }
  }
  return (
    <div className="scroll">
      <section className="me">
        <Kolam digits={personDigits(me)} n={5} stroke={0.15} live />
        <div><h1>{nameOf(me)}</h1><p>{me.fullName}<br />{longDate(me.dob)}</p><button type="button" className="btn btn-small btn-quiet" onClick={() => setSheet("edit")}><PencilSimple size={18} />{t("Edit")}</button></div>
      </section>

      {user.guest && <section className="keep"><h2>{t("Keep all this safe")}</h2><p>{t("You're a guest. If you lose this phone, Anka loses you too.")}</p><div><button type="button" className="btn btn-light" onClick={() => setSheet("signin")}>{t("Sign in or join")}</button></div></section>}

      <section className="block rows">
        <button type="button" onClick={() => setSheet("memory")}><span>{t("What Anka remembers")}<small>{t("See, correct or erase her notes")}</small></span><CaretRight size={18} /></button>
      </section>

      <section className="block"><h2>{t("People")}</h2><div className="rows">
        {people.filter((p) => !p.isSelf).map((p) => <button key={p.id} type="button" onClick={() => setSheet(p)}><span>{nameOf(p)}<small>{p.relation || longDate(p.dob)}</small></span><CaretRight size={18} /></button>)}
        <button type="button" onClick={() => setSheet("add")}><span className="accent">{t("Add someone")}</span></button>
      </div></section>

      <section className="block stack"><h2>{t("How it looks and reads")}</h2>
        <Choice<Theme> label={t("Appearance")} value={theme} options={[{ value: "system", label: t("Automatic") }, { value: "light", label: t("Light") }, { value: "dark", label: t("Dark") }]} onChange={setTheme} />
        <LanguageButton row />
        <Choice<Tradition> label={t("Tradition")} value={me.tradition} options={[{ value: "indian", label: t("Indian") }, { value: "western", label: t("Western") }]} onChange={tradition} />
      </section>

      <PushSwitch />

      <section className="block"><h2>{t("Account")}</h2>
        <p className="quiet">{user.guest ? t("Guest") : user.email}{left && <><br />{t("Left today: {chat} messages, {reading} readings", { chat: left.chat, reading: left.reading })}</>}</p>
        <div className="rows">
          <button type="button" onClick={() => setSheet("feedback")}>{t("Tell us what you think")}</button>
          <button type="button" onClick={exportAll}>{t("Export my data")}</button>
          {!user.guest && <ConfirmRow label={t("Sign out")} ask={t("Sign out on this phone?")} yes={t("Sign out")} danger={false} onYes={logout} />}
          <LegalLink page="privacy" className="">{t("Privacy Policy")}</LegalLink><LegalLink page="terms" className="">{t("Terms")}</LegalLink>
          <button type="button" className="danger" onClick={() => setSheet("delete")}>{t("Delete my account")}</button>
        </div>
      </section>
      <p className="chat-fine about">{t("Numerology is a tradition of interpretation, offered here for reflection and entertainment. Anka is an AI.")}</p>

      {sheet === "edit" && <PersonForm person={me} onClose={close} />}
      {sheet === "add" && <PersonForm onClose={close} stay />}
      {sheet === "memory" && <MemorySheet person={me} onClose={close} />}
      {sheet === "signin" && <AuthSheet onClose={close} />}
      {sheet === "feedback" && <FeedbackSheet onClose={close} />}
      {sheet === "delete" && <DeleteSheet onClose={close} />}
      {sheet && typeof sheet === "object" && <Sheet title={nameOf(sheet)} onClose={close}><OtherPerson p={sheet} onClose={close} /></Sheet>}
    </div>
  );
}

function OtherPerson({ p, onClose }: { p: Person; onClose: () => void }) {
  const [open, setOpen] = useState<null | "edit" | "memory">(null);
  return <div className="rows">
    <button type="button" onClick={() => setOpen("edit")}>{t("Edit details")}</button>
    <button type="button" onClick={() => setOpen("memory")}>{t("What Anka remembers")}</button>
    <ConfirmRow label={t("Remove {name}", { name: nameOf(p) })} ask={t("Remove {name} from your app, with their conversation and notes? We keep a copy of the conversation.", { name: nameOf(p) })} yes={t("Remove")} onYes={async () => { try { await removePerson(p.id); onClose(); } catch (e) { toast(errorText(e)); } }} />
    {open === "edit" && <PersonForm person={p} onClose={() => { setOpen(null); onClose(); }} />}
    {open === "memory" && <MemorySheet person={p} onClose={() => setOpen(null)} />}
  </div>;
}
