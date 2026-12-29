"use client";

import { CaretRight, Globe } from "@phosphor-icons/react";
import { useState } from "react";
import { tap } from "@/lib/device";
import { languages, t, type Lang } from "@/lib/i18n";
import { errorText, setLanguage, toast, useStore } from "@/lib/store";
import { Sheet } from "./ui";

/** Opens the language list. Every language is written in its own script, so it can be found from any other. */
export function LanguageButton({ row }: { row?: boolean }) {
  const lang = useStore((s) => s.lang);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<Lang | null>(null);
  const own = languages.find(([c]) => c === lang)![1].own;
  async function pick(code: Lang) {
    setBusy(code); tap();
    try { await setLanguage(code); setOpen(false); } catch (e) { toast(errorText(e)); }
    setBusy(null);
  }
  return <>
    {row ? <div className="rows"><button type="button" onClick={() => setOpen(true)}><span>{t("Language")}<small>{own}</small></span><CaretRight size={18} /></button></div>
      : <button type="button" className="lang" onClick={() => setOpen(true)} aria-label={`${t("Language")}: ${own}`}><Globe size={20} />{own}</button>}
    {open && <Sheet title={t("Language")} onClose={() => setOpen(false)}>
      <p className="quiet">{t("For the app and for Anka. She'll always answer in this language.")}</p>
      <div className="langs" role="radiogroup" aria-label={t("Language")}>
        {languages.map(([code, l]) => <button key={code} type="button" role="radio" aria-checked={code === lang} lang={code} className={code === lang ? "on" : ""} disabled={busy !== null} onClick={() => pick(code)}><b>{l.own}</b>{l.own !== l.name && <small lang="en">{l.name}</small>}</button>)}
      </div>
    </Sheet>}
  </>;
}
