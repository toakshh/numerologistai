"use client";

import { t } from "@/lib/i18n";
import { NUMBER_INFO, P } from "@engine";
import { askAnka, nameOf, type Chart, type Person } from "@/lib/store";
import { howOf, valueOf, type NumberKey } from "@/lib/words";
import { Kolam } from "./Kolam";
import { Sheet } from "./ui";

/** One number: what it is, how it was worked out, what it tends to mean. */
export function NumberSheet({ person, chart, k, onClose }: { person: Person; chart: Chart; k: NumberKey; onClose: () => void }) {
  const info = NUMBER_INFO[k] as { label: string; also?: string; about: string };
  const n = valueOf(chart, k)!;
  const debt = (chart.western as any)[k]?.debt as number | undefined;
  const you = person.isSelf;
  return (
    <Sheet title={`${t(info.label)} ${n}`} onClose={onClose}>
      <div className="stack number">
        <div className="number-head"><Kolam digits={[n, n, n]} n={3} stroke={0.26} draw={1100} /><p>{t(info.about)}{info.also && <small>{t("Also called {name}", { name: t(info.also) })}</small>}</p></div>
        <p className="how"><span>{t("How it's worked out")}</span>{howOf(chart, k)}</p>
        <dl className="facts">
          <div><dt>{you ? t("Your gift") : t("The gift")}</dt><dd>{t(P.gift(n))}</dd></div>
          <div><dt>{t("What it costs")}</dt><dd>{t(P.shadow(n))}</dd></div>
          <div><dt>{t("Work that fits")}</dt><dd>{t(P.work(n))}</dd></div>
          <div><dt>{t("Money")}</dt><dd>{t(P.money(n))}</dd></div>
          <div><dt>{t("Love")}</dt><dd>{t(P.love(n))}</dd></div>
          {debt && <div><dt>{t("Karmic debt {n}", { n: debt })}</dt><dd>{t(P.karmic(debt))}</dd></div>}
        </dl>
        <button type="button" className="btn" onClick={() => { onClose(); askAnka(you ? t("What does my {label} {n} mean for me right now?", { label: t(info.label), n }) : t("What does {name}'s {label} {n} say about them?", { name: nameOf(person), label: t(info.label), n })); }}>{t("Ask Anka about this")}</button>
      </div>
    </Sheet>
  );
}
