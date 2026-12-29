"use client";

import { stamp, t } from "@/lib/i18n";
import { ChatCircleDots, Copy, Flag } from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, streamApi } from "@/lib/api";
import { share, timeZone } from "@/lib/device";
import { askAnka, errorText, get, nameOf, set, toast, type Left, type Person, type Topic } from "@/lib/store";
import { blocks } from "@/lib/words";
import { AuthSheet } from "./Account";
import { FeedbackSheet } from "./Feedback";
import { ReportSheet } from "./Report";
import { Sheet, Thinking } from "./ui";

type Saved = { id: string; topicId: string; title: string; text: string; at: number };

export function ReadingPage({ topic, person, onClose }: { topic: Topic; person: Person; onClose: () => void }) {
  const [saved, setSaved] = useState<Saved | null | undefined>();
  const [live, setLive] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [sheet, setSheet] = useState<"report" | "auth" | "feedback" | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const write = useCallback(async (fresh = false) => {
    setError(null); setSaved(null); setLive("");
    let soFar = "";
    try {
      const r = await streamApi<Saved & Left>("/api/readings", { personId: person.id, topicId: topic.id, fresh: fresh || undefined, tz: timeZone() }, (t) => { soFar += t; if (alive.current) setLive(soFar); });
      set({ left: { chat: r.chat, reading: r.reading, resetsAt: r.resetsAt } });
      if (alive.current) setSaved({ id: r.id, topicId: topic.id, title: topic.title, text: r.text, at: r.at });
    } catch (e) { if (alive.current) setError(e as ApiError); }
    if (alive.current) setLive(null);
  }, [person.id, topic.id, topic.title]);

  useEffect(() => {
    api<{ readings: Saved[] }>(`/api/people/${person.id}/readings`).then(({ readings }) => { if (alive.current) setSaved(readings.find((r) => r.topicId === topic.id) ?? null); }).catch((e) => { if (alive.current) { setSaved(null); setError(e); } });
  }, [person.id, topic.id]);

  const text = live ?? saved?.text ?? "";
  const left = get().left?.reading ?? 0;
  const who = nameOf(person);
  return (
    <Sheet title={t(topic.title)} full onClose={onClose}>
      {saved === undefined && <Thinking label={t("Looking for a saved reading")} />}
      {saved === null && live === null && !error && (
        <div className="reading-start"><p>{t(topic.line)}</p><p className="quiet">{person.isSelf ? t("Anka will write this for you, from your numbers and what you've told her. It takes under a minute and stays here to read again.") : t("Anka will write this about {name}, from their numbers and what you've told her. It takes under a minute and stays here to read again.", { name: who })}</p>
          <button type="button" className="btn" onClick={() => write()}>{t("Write my reading")}</button><p className="quiet">{t("Readings left today: {n}", { n: left })}</p></div>
      )}
      {error && <div className="empty"><p>{error instanceof ApiError ? error.message : errorText(error)}</p>{["limit", "members"].includes(error.code) && error.extra?.guest !== false && get().user?.guest ? <button type="button" className="btn" onClick={() => setSheet("auth")}>{t("Create account")}</button> : !["limit", "age", "soon"].includes(error.code) && <button type="button" className="btn" onClick={() => write()}>{t("Try again")}</button>}</div>}
      {live === "" && <div className="reading-start"><Thinking label={t("Anka is writing")} /><p className="quiet" role="status">{t("Anka is laying out the numbers")}</p></div>}
      {text && <article className="reading" aria-busy={live !== null}>
        {saved && live === null && <p className="quiet">{t("Written on {date}", { date: stamp(saved.at, { day: "numeric", month: "long", year: "numeric" }) })}</p>}
        {blocks(text).map((b, i) => b.type === "ul" ? <ul key={i}>{b.items.map((x, j) => <li key={j}>{x}</li>)}</ul> : b.type === "h" ? <h3 key={i}>{b.text}</h3> : <p key={i} className={i === 0 ? "reading-lead" : undefined}>{b.text}</p>)}
      </article>}
      {saved && live === null && <footer className="reading-end">
        <button type="button" className="btn" onClick={() => { onClose(); askAnka(t("I just read \"{title}\". What's the one thing I should act on first?", { title: t(topic.title) })); }}>{t("Talk about it")}</button>
        <div><button type="button" className="btn-text" onClick={() => write(true)}>{t("Write it again")}</button><button type="button" className="icon" aria-label={t("Copy")} onClick={async () => { if (await share(saved.text.replace(/^#+ /gm, ""))) toast(t("Copied")); }}><Copy size={20} /></button><button type="button" className="icon" aria-label={t("Tell us what you think")} onClick={() => setSheet("feedback")}><ChatCircleDots size={20} /></button><button type="button" className="icon" aria-label={t("Report this reading")} onClick={() => setSheet("report")}><Flag size={20} /></button></div>
        <p className="quiet">{t("A numerological interpretation for reflection. Not medical, legal, financial or psychological advice.")}</p>
      </footer>}
      {sheet === "report" && saved && <ReportSheet readingId={saved.id} onClose={() => setSheet(null)} />}
      {sheet === "feedback" && saved && <ReadingFeedback id={saved.id} onClose={() => setSheet(null)} />}
      {sheet === "auth" && <AuthSheet onClose={() => { setSheet(null); setError(null); }} />}
    </Sheet>
  );
}

function ReadingFeedback({ id, onClose }: { id: string; onClose: () => void }) {
  const [value, setValue] = useState<1 | -1 | null>(null);
  if (value) return <FeedbackSheet readingId={id} value={value} onClose={onClose} />;
  return <Sheet title={t("How was this reading?")} onClose={onClose}><div className="stack"><button type="button" className="btn" onClick={() => setValue(1)}>{t("It felt right")}</button><button type="button" className="btn btn-quiet" onClick={() => setValue(-1)}>{t("Something was off")}</button></div></Sheet>;
}
