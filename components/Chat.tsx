"use client";

import { stamp, t } from "@/lib/i18n";
import { ArrowDown, ArrowUp, Copy, DotsThree, Flag, Phone, ThumbsDown, ThumbsUp } from "@phosphor-icons/react";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { LIMITS, greeting } from "@engine";
import { api, ApiError, streamApi } from "@/lib/api";
import { share, tap, timeZone } from "@/lib/device";
import { personDigits } from "@/lib/kolam";
import { activePerson, chartOf, errorText, nameOf, set, toast, useStore, type Chart, type Left } from "@/lib/store";
import { pieces, type NumberKey } from "@/lib/words";
import { AuthSheet } from "./Account";
import { FeedbackSheet } from "./Feedback";
import { Kolam } from "./Kolam";
import { MemorySheet } from "./Memory";
import { NumberSheet } from "./NumberSheet";
import { ReportSheet } from "./Report";
import { Room, Sheet, Thinking, onLongPaste } from "./ui";

type Help = { lines: { label: string; tel: string }[]; link: { label: string; url: string } };
type Msg = { id: string; role: "user" | "assistant"; text: string; at: number; help?: Help; feedback?: number; failed?: boolean; local?: boolean };
type ThreadData = { messages: Msg[]; more: boolean; opening: string | null; asks: string[]; left: Left };

export function Chat() {
  const person = useStore(activePerson)!;
  const left = useStore((s) => s.left);
  const notice = useStore((s) => s.notice);
  const guest = useStore((s) => s.user?.guest);
  const pending = useStore((s) => (s.tab === "anka" ? s.ask : null));
  const visible = useStore((s) => s.tab === "anka");
  const chart = chartOf(person);
  const hello = useMemo<Msg>(() => ({ id: "hello", role: "assistant", text: greeting(person, chart, t), at: 0, local: true }), [person.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [more, setMore] = useState(false);
  const [asks, setAsks] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [live, setLive] = useState<string | null>(null);
  const [limit, setLimit] = useState<string | null>(null);
  const [loadError, setLoadError] = useState("");
  const [sheet, setSheet] = useState<null | "menu" | "memory" | "auth" | { number: NumberKey } | { report: string } | { about: string; value: 1 | -1 }>(null);
  const [far, setFar] = useState(false);
  const opening = useRef<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);
  const busy = live !== null;

  const load = useCallback(async () => {
    setLoadError("");
    try {
      const t = await api<ThreadData>(`/api/people/${person.id}/thread`);
      opening.current = t.opening;
      setMsgs(t.messages.length ? [...t.messages, ...(t.opening ? [{ id: "opening", role: "assistant" as const, text: t.opening, at: Date.now(), local: true }] : [])] : [hello]);
      setMore(t.more); setAsks(t.asks); set({ left: t.left });
    } catch (e) { setLoadError(errorText(e)); }
  }, [person.id, hello]);
  useEffect(() => { load(); }, [load]);

  // Follow the conversation unless they have scrolled up to read.
  const toEnd = (smooth = false) => box.current?.scrollTo({ top: box.current.scrollHeight, behavior: smooth ? "smooth" : "instant" });
  useLayoutEffect(() => { if (visible && stick.current) toEnd(); }, [msgs, live, visible]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const seen = new IntersectionObserver(([e]) => { if (!box.current?.clientHeight) return; /* hidden tab */ stick.current = e.isIntersecting; setFar(!e.isIntersecting); }, { root: box.current, rootMargin: "0px 0px 120px 0px" });
    seen.observe(end.current!);
    // The keyboard makes this box shorter. Keep the latest words in view if they were before it opened.
    const size = new ResizeObserver(() => { if (stick.current) toEnd(); });
    size.observe(box.current!);
    return () => { seen.disconnect(); size.disconnect(); };
  }, []);
  useLayoutEffect(() => { const el = area.current; if (el) { el.style.height = "auto"; el.style.height = `${Math.min(el.scrollHeight, 132)}px`; } }, [draft, visible]);

  const send = useCallback(async (raw: string, retry?: Msg) => {
    const text = raw.trim();
    if (!text || busy) return;
    const mine: Msg = retry ?? { id: crypto.randomUUID(), role: "user", text, at: Date.now() };
    stick.current = true;
    setMsgs((m) => (retry ? (m ?? []).map((x) => (x.id === mine.id ? { ...x, failed: false } : x)) : [...(m ?? []), mine]));
    setDraft(""); setAsks([]); setLimit(null); setLive(""); tap("light");
    let soFar = "";
    try {
      const done = await streamApi<Msg & Left>("/api/chat", { personId: person.id, text, clientId: mine.id, tz: timeZone(), opening: Boolean(opening.current) || undefined }, (t) => { soFar += t; setLive(soFar); });
      opening.current = null;
      setMsgs((m) => [...(m ?? []), { id: done.id, role: "assistant", text: done.text, at: Date.now(), help: done.help }]);
      set({ left: { chat: done.chat, reading: done.reading, resetsAt: done.resetsAt } });
      // Anka updates her notes just after replying; pick up the questions they suggest.
      setTimeout(() => api<ThreadData>(`/api/people/${person.id}/thread`).then((t) => { if (t.messages.at(-1)?.id === done.id) setAsks(t.asks); }).catch(() => {}), 6000);
    } catch (e) {
      const err = e as ApiError;
      if (err.code === "limit") { setMsgs((m) => (m ?? []).filter((x) => x.id !== mine.id)); setDraft(text); setLimit(err.message); } else {
        setMsgs((m) => (m ?? []).map((x) => (x.id === mine.id ? { ...x, failed: true } : x)));
        toast(errorText(e));
      }
    } finally { setLive(null); }
  }, [busy, person.id]);

  useEffect(() => { if (pending && msgs && !busy) { set({ ask: null }); send(pending); } }, [pending, msgs, busy, send]);

  async function older() {
    const el = box.current!, height = el.scrollHeight;
    try {
      const t = await api<ThreadData>(`/api/people/${person.id}/thread?before=${msgs![0].at}`);
      stick.current = false;
      setMsgs((m) => [...t.messages, ...(m ?? [])]); setMore(t.more);
      requestAnimationFrame(() => { el.scrollTop += el.scrollHeight - height; });
    } catch (e) { toast(errorText(e)); }
  }
  /** Notes the opinion at once, then asks why. Tapping again takes it back. */
  async function rate(msg: Msg, value: 1 | -1) {
    const next = msg.feedback === value ? 0 : value;
    setMsgs((all) => all!.map((x) => (x.id === msg.id ? { ...x, feedback: next } : x)));
    api("/api/feedback", "POST", { messageId: msg.id, value: next }).catch(() => {});
    if (next) setSheet({ about: msg.id, value: next });
  }
  async function clear() {
    try { await api(`/api/people/${person.id}/thread`, "DELETE"); setMsgs([hello]); setMore(false); setAsks([]); opening.current = null; setSheet(null); } catch (e) { toast(errorText(e)); }
  }

  const last = msgs?.at(-1);
  const name = nameOf(person);
  const starters = asks.length ? asks : msgs?.length === 1 ? (person.isSelf ? [t("When does my golden period start?"), t("What suits me for work?"), t("Am I a good match with someone?")] : [t("How do {name} and I fit?", { name }), t("What does {name} need from me?", { name })]) : [];

  return (
    <>
      <header className="chat-top">
        <Kolam digits={personDigits(person)} n={3} stroke={0.3} className="chat-mark" />
        <div><h1>{t("Anka")}</h1><p>{person.isSelf ? t("AI numerologist") : t("Reading for {name}", { name })}</p></div>
        <button type="button" className="icon" aria-label={t("Conversation options")} onClick={() => setSheet("menu")}><DotsThree size={26} weight="bold" /></button>
      </header>
      <div className="chat-scroll" ref={box} role="log" aria-label={t("Conversation with Anka")} aria-busy={busy}>
        {more && <button type="button" className="btn-text older" onClick={older}>{t("Earlier messages")}</button>}
        {!msgs && !loadError && <div className="chat-wait"><Thinking label={t("Opening your conversation")} /></div>}
        {loadError && <div className="empty"><p>{loadError}</p><button type="button" className="btn" onClick={load}>{t("Try again")}</button></div>}
        {msgs?.map((m, i) => {
          const newDay = m.at > 0 && (i === 0 || msgs[i - 1].at > 0) && (i === 0 || new Date(msgs[i - 1].at).toDateString() !== new Date(m.at).toDateString());
          return (
            <div key={m.id}>
              {newDay && i > 0 && <p className="chat-day">{dayLabel(m.at)}</p>}
              <Bubble m={m} chart={chart} own={person.isSelf} onNumber={(number) => setSheet({ number })} onRetry={() => send(m.text, m)} />
              {m === last && m.role === "assistant" && !m.local && !busy && (
                <div className="chat-acts">
                  <button type="button" className="icon" aria-label={t("Copy")} onClick={async () => { if (await share(m.text)) toast(t("Copied")); }}><Copy size={18} /></button>
                  <button type="button" className={`icon ${m.feedback === 1 ? "on" : ""}`} aria-pressed={m.feedback === 1} aria-label={t("This felt right")} onClick={() => rate(m, 1)}><ThumbsUp size={18} weight={m.feedback === 1 ? "fill" : "regular"} /></button>
                  <button type="button" className={`icon ${m.feedback === -1 ? "on" : ""}`} aria-pressed={m.feedback === -1} aria-label={t("This felt off")} onClick={() => rate(m, -1)}><ThumbsDown size={18} weight={m.feedback === -1 ? "fill" : "regular"} /></button>
                  <button type="button" className="icon" aria-label={t("Report this reply")} onClick={() => setSheet({ report: m.id })}><Flag size={18} /></button>
                </div>
              )}
            </div>
          );
        })}
        {busy && (live ? <div className="said said-anka"><Living text={live} /></div> : <Thinking />)}
        <div ref={end} className="chat-end" />
      </div>
      {far && msgs && msgs.length > 2 && <button type="button" className="to-end" aria-label={t("Go to the latest message")} onClick={() => { stick.current = true; toEnd(true); }}><ArrowDown size={20} /></button>}
      <div className="chat-foot">
        {starters.length > 0 && !busy && !draft && !last?.help && <div className="starters">{starters.map((a) => <button key={a} type="button" onClick={() => send(a)}>{a}</button>)}</div>}
        {(limit || notice) && <div className="chat-note" role="status"><p>{limit || t(notice)}</p>{limit && guest && <button type="button" className="btn btn-small" onClick={() => setSheet("auth")}>{t("Create account")}</button>}</div>}
        <Room used={draft.length} max={LIMITS.message} />
        <form className="composer" onSubmit={(e) => { e.preventDefault(); send(draft); }}>
          <textarea ref={area} rows={1} value={draft} maxLength={LIMITS.message} onPaste={onLongPaste(LIMITS.message)} enterKeyHint="send" aria-label={t("Message Anka")} placeholder={t("Tell Anka what's going on")} onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(draft); } }} />
          <button type="submit" aria-label={t("Send")} disabled={!draft.trim() || busy}><ArrowUp size={22} weight="bold" /></button>
        </form>
        <p className="chat-fine">{left && left.chat <= 3 && !limit ? t("Messages left today: {n}", { n: left.chat }) : t("For reflection, not advice. Anka is an AI and can be wrong.")}</p>
      </div>
      {sheet === "menu" && <Sheet title={t("Conversation")} onClose={() => setSheet(null)}><div className="rows">
        <button type="button" onClick={() => setSheet("memory")}>{t("What Anka remembers")}</button>
        <ConfirmRow label={t("Clear this conversation")} ask={t("Clear this chat from your app? Anka won't see it any more, and her notes stay unless you remove them. We keep a copy.")} yes={t("Clear")} onYes={clear} />
      </div></Sheet>}
      {sheet === "memory" && <MemorySheet person={person} onClose={() => setSheet(null)} />}
      {sheet === "auth" && <AuthSheet onClose={() => { setSheet(null); setLimit(null); }} />}
      {sheet && typeof sheet === "object" && "number" in sheet && <NumberSheet person={person} chart={chart} k={sheet.number} onClose={() => setSheet(null)} />}
      {sheet && typeof sheet === "object" && "about" in sheet && <FeedbackSheet messageId={sheet.about} value={sheet.value} onClose={() => setSheet(null)} />}
      {sheet && typeof sheet === "object" && "report" in sheet && <ReportSheet messageId={sheet.report} onClose={() => setSheet(null)} />}
    </>
  );
}

const dayLabel = (at: number) => {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 864e5);
  return days === 0 ? t("Today") : days === 1 ? t("Yesterday") : stamp(at, { weekday: "long", day: "numeric", month: "long" });
};

const Bubble = memo(function Bubble({ m, chart, own, onNumber, onRetry }: { m: Msg; chart: Chart; own: boolean; onNumber: (k: NumberKey) => void; onRetry: () => void }) {
  if (m.role === "user") return <div className={`said said-you ${m.failed ? "failed" : ""}`}><p>{m.text}</p>{m.failed && <button type="button" className="link" onClick={onRetry}>{t("Not answered. Try again")}</button>}</div>;
  return (
    <div className={`said said-anka ${m.local ? "said-first" : ""}`}>
      {m.text.split(/\n{2,}/).map((para, i) => <p key={i} style={m.local ? { animationDelay: `${i * 260}ms` } : undefined}>{own ? pieces(para, chart).map((x, j) => (typeof x === "string" ? x : <button key={j} type="button" className="num" onClick={() => onNumber(x.key)}>{x.text}</button>)) : para}</p>)}
      {m.help && <div className="help">
        {m.help.lines.map((l) => <a key={l.tel} href={`tel:${l.tel}`}><Phone size={20} weight="fill" /><span><b>{l.tel}</b>{t(l.label)}</span></a>)}
        <a href={m.help.link.url} target="_blank" rel="noreferrer"><span>{t(m.help.link.label)}</span></a>
      </div>}
    </div>
  );
}, (a, b) => a.m === b.m && a.chart === b.chart);

/** Text as it arrives. Each new run of words settles in instead of snapping. */
function Living({ text }: { text: string }) {
  const runs = useRef<string[]>([]);
  const shown = runs.current.join("");
  if (text.length > shown.length) runs.current = [...runs.current, text.slice(shown.length)];
  const paras: { run: string; key: string }[][] = [[]];
  runs.current.forEach((r, i) => r.split(/(\n{2,})/).forEach((bit, j) => { if (/^\n{2,}$/.test(bit)) paras.push([]); else if (bit) paras.at(-1)!.push({ run: bit, key: `${i}-${j}` }); }));
  return <>{paras.map((p, i) => <p key={i}>{p.flatMap(({ run, key }) => run.split(/(?<=\s)/).map((w, k) => <span key={`${key}-${k}`} className="word" style={{ animationDelay: `${Math.min(k * 26, 900)}ms` }}>{w}</span>))}</p>)}</>;
}

export function ConfirmRow({ label, ask, yes, onYes, danger = true }: { label: string; ask: string; yes: string; onYes: () => void; danger?: boolean }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" className={danger ? "danger" : ""} onClick={() => setAsking(true)}>{label}</button>;
  return <div className="confirm" role="alertdialog" aria-label={ask}><p>{ask}</p><div><button type="button" className="btn btn-danger" autoFocus onClick={onYes}>{yes}</button><button type="button" className="btn btn-quiet" onClick={() => setAsking(false)}>{t("Keep")}</button></div></div>;
}
