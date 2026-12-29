"use client";

import { Bell, CaretRight } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { pictureUrl } from "@/lib/api";
import { stamp, t } from "@/lib/i18n";
import { notNow, turnOff, turnOn } from "@/lib/push";
import { errorText, loadInbox, openNotice, seeInbox, set, toast, useStore } from "@/lib/store";
import { Sheet, Switch } from "./ui";

const change = (fn: () => Promise<void>) => fn().catch((e) => toast(errorText(e)));

export function BellButton() {
  const unread = useStore((s) => s.unread);
  if (unread === null) return null;
  return <button type="button" className="icon bell" onClick={() => set({ inboxOpen: true })} aria-label={unread ? t("Notifications, {n} new", { n: unread }) : t("Notifications")}><Bell size={24} weight={unread ? "fill" : "regular"} />{unread > 0 && <span aria-hidden>{unread > 9 ? "9+" : unread}</span>}</button>;
}

export function InboxSheet() {
  const items = useStore((s) => s.inbox);
  const push = useStore((s) => s.push);
  const [failed, setFailed] = useState(false);
  // What was new when this opened stays marked until it closes.
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  useEffect(() => { loadInbox().then((list) => { setFresh(new Set(list.filter((x) => !x.seen).map((x) => x.id))); seeInbox(); }).catch(() => setFailed(true)); }, []);
  return (
    <Sheet title={t("Notifications")} onClose={() => set({ inboxOpen: false })}>
      {(push === "new" || push === "off") && <div className="inbox-ask"><p>{t("Get these on your phone, even when the app is closed.")}</p><button type="button" className="btn btn-small" onClick={() => change(turnOn)}>{t("Turn on")}</button></div>}
      {items?.length ? <ul className="inbox">{items.map((x) => {
        const inside = <>
          {x.picture && <img src={pictureUrl(x.picture)} alt="" loading="lazy" />}
          <span><b>{x.title}</b><span>{x.body}</span><small>{fresh.has(x.id) && <em>{t("New")}</em>}{stamp(x.at, { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })}</small></span>
        </>;
        return <li key={x.id}>{x.open === "inbox" ? <div>{inside}</div> : <button type="button" onClick={() => openNotice(x.id, x.open)}>{inside}<CaretRight size={18} /></button>}</li>;
      })}</ul> : <p className="quiet inbox-none">{failed && !items ? t("These couldn't be loaded. Check your connection and try again.") : items ? t("Nothing yet. Notes about your day and news about the app will show up here.") : t("One moment")}</p>}
    </Sheet>
  );
}

/** Under You. Only where this phone can be reached at all. */
export function PushSwitch() {
  const push = useStore((s) => s.push);
  if (push === "none") return null;
  return <section className="block"><h2>{t("Notifications")}</h2><Switch label={t("On this phone")} hint={push === "blocked" ? t("Turned off in your phone's settings. Allow them there first.") : t("Your day, and news about the app")} on={push === "on"} disabled={push === "blocked"} onChange={(on) => change(on ? turnOn : turnOff)} /></section>;
}

let opens = 0;
function cameBack() {
  if (!opens) try { opens = Number(localStorage.getItem("nai.opens") ?? 0) + 1; localStorage.setItem("nai.opens", String(opens)); } catch { opens = 1; }
  return opens > 1;
}
/** Asked once, on Today, after someone has come back to the app. Never as a surprise at the start. */
export function PushAsk() {
  const push = useStore((s) => s.push);
  if (push !== "new" || !cameBack()) return null;
  return <section className="block push-ask"><h2>{t("Shall Anka write to you?")}</h2><p>{t("A line about your day now and then, and news about the app. You can turn it off any time.")}</p><div><button type="button" className="btn btn-small" onClick={() => change(turnOn)}>{t("Yes, please")}</button><button type="button" className="btn-text" onClick={notNow}>{t("Not now")}</button></div></section>;
}
