"use client";

import { m, t } from "@/lib/i18n";
import { ChatTeardrop, DotsNine, SunHorizon, UserCircle } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { startNative, systemBars, tap } from "@/lib/device";
import { boot, get, isDark, loadInbox, loadStatus, refreshDay, set, startTheme, useStore, type Tab } from "@/lib/store";
import { keepPush } from "@/lib/push";
import { Chat } from "./Chat";
import { InboxSheet } from "./Inbox";
import { Numbers } from "./Numbers";
import { Onboarding } from "./Onboarding";
import { TermsGate } from "./Terms";
import { Thread } from "./Thread";
import { Today } from "./Today";
import { Toast } from "./ui";
import { You } from "./You";

const TABS = [["today", m("Today"), SunHorizon], ["anka", m("Anka"), ChatTeardrop], ["numbers", m("Numbers"), DotsNine], ["you", m("You"), UserCircle]] as const;
const LOOP = { rx: 27, ry: 21 };

export function Shell() {
  const phase = useStore((s) => s.phase);
  const tab = useStore((s) => s.tab);
  const theme = useStore((s) => s.theme);
  const activeId = useStore((s) => s.activeId);
  const lang = useStore((s) => s.lang);
  const stale = useStore((s) => s.user?.termsOk === false);
  const userId = useStore((s) => s.user?.id);
  const pushOpen = useStore((s) => s.pushOpen);
  const inboxOpen = useStore((s) => s.inboxOpen);
  const [seen, setSeen] = useState<Set<Tab>>(new Set());

  useEffect(() => {
    const stop = startTheme();
    boot();
    startNative(() => { if (get().phase === "app" && get().tab !== "today") { set({ tab: "today" }); return true; } return false; });
    const wake = () => { if (document.visibilityState === "visible") { refreshDay(); loadStatus(); if (get().phase === "app") { loadInbox().catch(() => {}); keepPush(); } } };
    document.addEventListener("visibilitychange", wake);
    return () => { stop(); document.removeEventListener("visibilitychange", wake); };
  }, []);
  useEffect(() => { if (phase === "app" && !stale) { setSeen((s) => (s.has(tab) ? s : new Set(s).add(tab))); systemBars(tab === "today" || isDark(), isDark()); } }, [phase, tab, theme, stale]);

  useEffect(() => { if (phase === "app") keepPush(); }, [phase, userId, pushOpen]);

  if (phase === "boot") return <div className="boot" />;
  if (phase === "back") return <main className="boot boot-back"><p>{t("Go back to the window you started from. You can close this one.")}</p></main>;
  if (phase === "welcome") return <><Onboarding key={lang} /><Toast /></>;
  if (stale) return <><TermsGate key={lang} /><Toast /></>;
  const index = TABS.findIndex(([id]) => id === tab);
  // Screens stay mounted once opened, so moving between them keeps your place.
  const show = (id: Tab) => ({ className: `screen screen-${id}`, hidden: tab !== id });
  return (
    <div className="shell">
      <div {...show("today")}>{(seen.has("today") || tab === "today") && <Today key={`${activeId}${lang}`} />}</div>
      <div {...show("anka")}>{(seen.has("anka") || tab === "anka") && <Chat key={`${activeId}${lang}`} />}</div>
      <div {...show("numbers")}>{(seen.has("numbers") || tab === "numbers") && <Numbers key={`${activeId}${lang}`} />}</div>
      <div {...show("you")}>{(seen.has("you") || tab === "you") && <You key={lang} />}</div>
      <nav className="tabs" aria-label={t("Main")}>
        <Thread count={TABS.length} index={index} line={9} loop={LOOP} />
        {TABS.map(([id, label, Icon]) => (
          <button key={id} type="button" className={tab === id ? "on" : ""} aria-current={tab === id ? "page" : undefined} onClick={() => { if (tab !== id) tap(); set({ tab: id }); }}>
            <Icon size={24} weight={tab === id ? "fill" : "regular"} /><span>{t(label)}</span>
          </button>
        ))}
      </nav>
      {inboxOpen && <InboxSheet key={lang} />}
      <Toast />
    </div>
  );
}
