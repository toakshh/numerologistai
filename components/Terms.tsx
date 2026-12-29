"use client";

import { useEffect, useState } from "react";
import { systemBars } from "@/lib/device";
import { t } from "@/lib/i18n";
import { acceptTerms, errorText, get, logout, set, useStore } from "@/lib/store";
import { LegalLink } from "./Legal";

function TermsTick({ missing }: { missing: boolean }) {
  const accepted = useStore((s) => s.accepted);
  return (
    <div className="terms">
      <label className="tick"><input type="checkbox" checked={accepted} aria-invalid={missing} aria-describedby={missing ? "terms-missing" : undefined} onChange={(e) => set({ accepted: e.target.checked })} /><span>{t("I'm 18 or older, and I accept the terms and the privacy policy.")}</span></label>
      <p className="terms-read">{t("Read them:")} <LegalLink page="terms">{t("Terms")}</LegalLink> <LegalLink page="privacy">{t("Privacy Policy")}</LegalLink></p>
      {missing && <p id="terms-missing" className="terms-missing" role="alert">{t("Tick the box to continue.")}</p>}
    </div>
  );
}

/** The box, and a check to run before anything that opens an account. Not shown to someone who has already accepted. */
export function useTerms(always = false) {
  const needed = useStore((s) => !s.user) || always;
  const accepted = useStore((s) => s.accepted);
  const [asked, setAsked] = useState(false);
  return { tick: needed ? <TermsTick missing={asked && !accepted} /> : null, agreed: () => { const ok = !needed || get().accepted; setAsked(!ok); return ok; } };
}

/** Stands in front of the app when the terms have changed since someone accepted them. */
export function TermsGate() {
  const { tick, agreed } = useTerms(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { systemBars(true, true); }, []);
  async function go() { if (!agreed()) return; setBusy(true); setError(""); try { await acceptTerms(); } catch (e) { setError(errorText(e)); setBusy(false); } }
  return (
    <main className="welcome terms-gate">
      <h1>{t("Our terms have changed")}</h1>
      <p>{t("Please read and accept them before you talk to Anka again. Your conversations are still here.")}</p>
      <div className="welcome-go">
        {tick}
        {error && <p className="welcome-error" role="alert">{error}</p>}
        <button type="button" className="btn btn-light" onClick={go} disabled={busy} aria-busy={busy}>{busy ? t("One moment") : t("Continue")}</button>
        <button type="button" className="btn-text" onClick={() => logout()}>{t("Sign out")}</button>
      </div>
    </main>
  );
}
