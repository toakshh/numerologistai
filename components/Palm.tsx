"use client";

import { ArrowRight, Check, HandPalm } from "@phosphor-icons/react";
import { useEffect, useMemo, useState } from "react";
import { PALM_TEXT, TRAITS, comparePalm, forecast, matchedTimes, NUMBER_INFO } from "@engine";
import { tap } from "@/lib/device";
import { listOf, longDate, m, t } from "@/lib/i18n";
import { PhotoError, preparePhoto, type Photo } from "@/lib/photo";
import { api } from "@/lib/api";
import type { Details } from "@/lib/exif";
import { askAnka, errorText, forgetPalms, sendPalms, toast, useStore, type Chart, type Person } from "@/lib/store";
import { Lesson } from "./Lesson";
import { palmLesson } from "./lessons";
import { LegalLink } from "./Legal";
import { Choice, Sheet, Thinking } from "./ui";

type Side = "left" | "right";
export const AREA: Record<string, string> = { work: m("work"), money: m("money"), love: m("love"), home: m("home and family"), study: m("study"), change: m("a move or a change"), endings: m("finishing things") };

/** Shown only when the palm and the numbers, read separately, say the same thing. */
export const Matched = () => <span className="matched"><Check size={13} weight="bold" aria-hidden />{t("Matched")}</span>;

/** Everything the two readings say together, and when. Null until palms have been added. */
export function usePalms(person: Person, chart: Chart) {
  const today = useStore((s) => s.today);
  return useMemo(() => {
    const both = person.palm ? comparePalm(chart, person.palm) : null;
    return both && { ...both, times: matchedTimes(both, forecast(person, chart, today)) };
  }, [person, chart, today]);
}

export function Palms({ person, chart }: { person: Person; chart: Chart }) {
  const offered = useStore((s) => s.palms);
  const both = usePalms(person, chart);
  const [open, setOpen] = useState(false);
  if (!person.isSelf || (!offered && !both)) return null;
  return (
    <section className="block palms">
      <div className="head"><h2>{t("Your palms")}</h2><Lesson title={t("Palms and numbers")} steps={() => palmLesson(chart)} /></div>
      {!both ? <p className="quiet">{t("Optional. Add a photo of each palm to see where your hands and your numbers say the same thing.")}</p>
        : both.matched.length ? <ul className="matches">{both.matched.slice(0, 3).map((r) => <li key={r.id}><p><Matched /><b>{t(TRAITS[r.id].name)}</b></p><p>{t(TRAITS[r.id].says)}</p></li>)}</ul>
        : <p>{t("Your hands and your numbers stress different things. That's common, and worth a look.")}</p>}
      <button type="button" className="ask" onClick={() => { setOpen(true); tap(); }}><span>{both ? t("See the full palm reading") : t("Read my palms")}</span><ArrowRight size={20} /></button>
      {open && <PalmSheet person={person} chart={chart} onClose={() => setOpen(false)} />}
    </section>
  );
}

function PalmSheet({ person, chart, onClose }: { person: Person; chart: Chart; onClose: () => void }) {
  const [again, setAgain] = useState(false);
  return (
    <Sheet title={t("Your palms")} full onClose={onClose}>
      {person.palm && !again ? <Report person={person} chart={chart} onAgain={() => setAgain(true)} onClose={onClose} /> : <Photos person={person} onDone={() => setAgain(false)} />}
    </Sheet>
  );
}

function Photos({ person, onDone }: { person: Person; onDone: () => void }) {
  const [photos, setPhotos] = useState<Partial<Record<Side, Photo>>>({});
  const [writes, setWrites] = useState<Side>(person.palm?.writes ?? "right");
  const [agreed, setAgreed] = useState(false);
  const [asked, setAsked] = useState(false);
  const [wrong, setWrong] = useState<{ side?: Side; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [working, setWorking] = useState<Side | null>(null);

  async function pick(side: Side, file?: File) {
    if (!file) return;
    setWrong(null); setWorking(side);
    await new Promise((r) => setTimeout(r, 40)); // let the screen say so first
    try { const p = await preparePhoto(file); setPhotos((o) => ({ ...o, [side]: p })); tap(); } catch (e) { setWrong({ side, text: e instanceof PhotoError ? e.message : errorText(e) }); }
    setWorking(null);
  }
  async function send() {
    setAsked(true);
    if (!agreed || !photos.left || !photos.right || busy) return;
    setBusy(true); setWrong(null);
    try { await sendPalms(person.id, { left: photos.left.data, right: photos.right.data, writes, details: { left: photos.left.details, right: photos.right.details } }); tap("done"); onDone(); } catch (e) {
      const side = (e as { extra?: { side?: Side } }).extra?.side;
      if (side) setPhotos((o) => ({ ...o, [side]: undefined }));
      setWrong({ side, text: errorText(e) }); setBusy(false);
    }
  }
  if (busy) return <div className="palm-wait"><div className="palm-pair">{(["left", "right"] as const).map((s) => <div key={s} className="palm-photo"><img src={photos[s]!.url} alt="" /></div>)}</div><Thinking label={t("Looking at the lines in your hands")} /><p aria-hidden>{t("Looking at the lines in your hands")}</p></div>;
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); send(); }}>
      <p>{t("Open your hand, palm to the camera, near a window. Fill the picture, and keep the flash off.")}</p>
      <div className="palm-pair">
        {(["left", "right"] as const).map((side) => <Slot key={side} side={side} working={working === side} photo={photos[side]} wrong={wrong?.side === side ? wrong.text : asked && !photos[side] ? t("Add this photo") : ""} onPick={(f) => pick(side, f)} />)}
      </div>
      <Choice label={t("Which hand do you write with?")} value={writes} options={[{ value: "left", label: t("Left") }, { value: "right", label: t("Right") }]} onChange={setWrites} />
      <div className="terms">
        <label className="tick"><input type="checkbox" checked={agreed} aria-invalid={asked && !agreed} onChange={(e) => setAgreed(e.target.checked)} /><span>{t("These are my own hands. I agree to the photos being read by our AI provider, and kept with the details my camera saved.")}</span></label>
        <ul className="palm-keep">
          <li>{t("Fingerprints are blurred on your phone, before anything is sent.")}</li>
          <li>{t("We keep the blurred photos, when and where they were taken if your camera noted it, and your phone model.")}</li>
          <li>{t("You can see and erase all of it at any time.")}</li>
        </ul>
        <p className="terms-read"><LegalLink page="privacy">{t("Privacy Policy")}</LegalLink></p>
        {asked && !agreed && <p className="terms-missing" role="alert">{t("Tick the box to continue.")}</p>}
      </div>
      {wrong && !wrong.side && <p className="field-error" role="alert">{wrong.text}</p>}
      <button type="submit" className="btn">{t("Read my palms")}</button>
    </form>
  );
}

function Slot({ side, photo, working, wrong, onPick }: { side: Side; photo?: Photo; working: boolean; wrong: string; onPick: (f?: File) => void }) {
  const name = side === "left" ? t("Left palm") : t("Right palm");
  const input = (camera: boolean) => <input type="file" accept="image/*" {...(camera ? { capture: "environment" as const } : {})} onChange={(e) => { onPick(e.target.files?.[0]); e.target.value = ""; }} />;
  return (
    <div className={`palm-slot ${wrong ? "palm-wrong" : ""}`}>
      <label className="palm-photo">{photo ? <img src={photo.url} alt={name} /> : <HandPalm size={72} weight="light" aria-hidden style={side === "left" ? { transform: "scaleX(-1)" } : undefined} />}<b role={working ? "status" : undefined}>{working ? t("Blurring fingerprints") : photo ? t("Take it again") : name}</b>{input(true)}</label>
      <label className="palm-pick">{t("Choose a photo")}{input(false)}</label>
      {wrong && <p className="field-error" role="alert">{wrong}</p>}
    </div>
  );
}

type Stored = { photos: Record<Side, { image: string; details: Details }> | null; device: string | null };
/** Exactly what is kept, shown to the person it belongs to. */
function Kept({ person }: { person: Person }) {
  const [got, setGot] = useState<Stored | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { let on = true; api<Stored>(`/api/people/${person.id}/palm`).then((r) => { if (on) setGot(r); }).catch(() => { if (on) setFailed(true); }); return () => { on = false; }; }, [person.id, person.palm?.at]);
  if (failed || (got && !got.photos)) return null;
  const facts = (d: Details) => [
    d.takenAt && t("Taken: {when}", { when: `${longDate(d.takenAt.slice(0, 10))}, ${d.takenAt.slice(11, 16)}` }), (d.make || d.model) && t("Camera: {name}", { name: d.model && d.make && !d.model.toLowerCase().startsWith(d.make.toLowerCase()) ? `${d.make} ${d.model}` : d.model ?? d.make! }),
    d.lat !== undefined && d.lon !== undefined ? t("Place: {place}", { place: `${d.lat.toFixed(4)}, ${d.lon.toFixed(4)}` }) : t("Place: not in the photo"),
  ].filter(Boolean) as string[];
  return (
    <section>
      <h3>{t("What we keep")}</h3>
      <p className="quiet">{t("These are the only copies. Your fingerprints and the fine ridges of your skin are gone from them.")}</p>
      <div className="palm-pair">{(["left", "right"] as const).map((side) => <figure key={side}><div className="palm-photo">{got?.photos && <img src={`data:image/jpeg;base64,${got.photos[side].image}`} alt={side === "left" ? t("Left palm") : t("Right palm")} />}</div>{got?.photos && <figcaption>{facts(got.photos[side].details).map((x) => <p key={x} className="quiet">{x}</p>)}</figcaption>}</figure>)}</div>
      {got?.device && <p className="quiet">{t("Sent from: {device}", { device: got.device })}</p>}
    </section>
  );
}

type Row = NonNullable<ReturnType<typeof comparePalm>>["matched"][number];
const text = (field: string, value: string) => PALM_TEXT[field][value];
const low = (s: string) => s[0].toLocaleLowerCase() + s.slice(1);

function Report({ person, chart, onAgain, onClose }: { person: Person; chart: Chart; onAgain: () => void; onClose: () => void }) {
  const both = usePalms(person, chart)!, { hands, writes } = person.palm!, main = hands[writes], other = hands[writes === "left" ? "right" : "left"];
  const [sure, setSure] = useState(false);
  const why = (r: Row) => t("Palm: {palm}. Numbers: {numbers}.", { palm: listOf(r.seen.map((s) => low(t(text(s.field, s.value)[0])))), numbers: listOf(r.from.map((n) => `${t(NUMBER_INFO[n.key as "mulank"].label)} ${n.value}`)) });
  const seen = Object.entries(main).filter(([, v]) => v !== "unsure"), changed = Object.entries(other).filter(([k, v]) => v !== "unsure" && main[k] !== "unsure" && main[k] !== v);
  async function remove() { try { await forgetPalms(person.id); onClose(); toast(t("Your palm reading and photos are erased.")); } catch (e) { toast(errorText(e)); } }
  return (
    <div className="palm-report">
      <section>
        <h3>{t("Where both agree")}</h3>
        {both.matched.length ? <ul className="matches">{both.matched.map((r) => { const at = both.times.find((x) => x.trait === r.id); return (
          <li key={r.id}><p><Matched /><b>{t(TRAITS[r.id].name)}</b></p><p>{t(TRAITS[r.id].says)}</p><p className="quiet">{why(r)}</p>
            {at && <p className="match-time">{t("Strongest time for {area}: {from} to {to}.", { area: t(AREA[at.area]), from: longDate(at.from), to: longDate(at.to) })}</p>}</li>); })}</ul>
          : <p>{t("Nothing was strong in both this time. Your hands and your numbers stress different things.")}</p>}
        <p className="quiet">{t("Matched means two traditions, read separately, say the same thing. It isn't proof, and it doesn't make something certain.")}</p>
      </section>
      {both.differ.length > 0 && <section><h3>{t("Where they differ")}</h3>{both.differ.map((r) => <p key={r.id}>{t("Your palm says: {palm} Your numbers say: {numbers} Which one do you recognise?", { palm: t(TRAITS[r.id].says), numbers: t(TRAITS[r.against!].says) })}</p>)}</section>}
      {both.palmOnly.length > 0 && <section><h3>{t("Only in your palm")}</h3><ul className="matches">{both.palmOnly.map((r) => <li key={r.id}><p><b>{t(TRAITS[r.id].name)}</b></p><p>{t(TRAITS[r.id].says)}</p></li>)}</ul></section>}
      <section><h3>{writes === "left" ? t("Your left hand, line by line") : t("Your right hand, line by line")}</h3><dl className="facts">{seen.map(([k, v]) => <div key={k}><dt>{t(text(k, v)[0])}</dt><dd>{t(text(k, v)[1])}</dd></div>)}</dl></section>
      {changed.length > 0 && <section><h3>{t("What your other hand adds")}</h3><p className="quiet">{t("By tradition, the hand you don't write with shows what you began with. Here it differs.")}</p><dl className="facts">{changed.map(([k, v]) => <div key={k}><dt>{t(text(k, v)[0])}</dt><dd>{t(text(k, v)[1])}</dd></div>)}</dl></section>}
      <Kept person={person} />
      <div className="palm-end">
        <button type="button" className="btn" onClick={() => { onClose(); askAnka(t("What do my palms and my numbers say together?")); }}>{t("Talk it through with Anka")}</button>
        <button type="button" className="btn btn-quiet" onClick={onAgain}>{t("Take new photos")}</button>
        {sure ? <div className="confirm"><p>{t("Erase your palm reading and both photos?")}</p><div><button type="button" className="btn btn-danger" onClick={remove}>{t("Erase")}</button><button type="button" className="btn btn-quiet" onClick={() => setSure(false)}>{t("Keep")}</button></div></div>
          : <button type="button" className="btn-text" onClick={() => setSure(true)}>{t("Erase my palm reading")}</button>}
      </div>
    </div>
  );
}
