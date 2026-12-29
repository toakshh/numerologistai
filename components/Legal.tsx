"use client";

import { t } from "@/lib/i18n";
import { useState, type ReactNode } from "react";
import { LEGAL, type LegalPage } from "@/lib/legal";
import { Sheet } from "./ui";

export function LegalText({ page }: { page: LegalPage }) {
  return <div className="prose">{LEGAL[page].sections.map((s) => <section key={s.h}><h3>{s.h}</h3>{s.p.map((p) => <p key={p}>{p}</p>)}</section>)}</div>;
}
export function LegalLink({ page, children, className }: { page: LegalPage; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className={className ?? "link"} onClick={() => setOpen(true)}>{children}</button>
    {open && <Sheet title={t(LEGAL[page].title)} full onClose={() => setOpen(false)}><LegalText page={page} /></Sheet>}
  </>;
}
