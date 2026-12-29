"use client";

import { ArrowLeft } from "@phosphor-icons/react";
import { useState } from "react";
import { LIMITS } from "@engine";
import { m, t } from "@/lib/i18n";
import { googleReady, signInWithGoogle } from "@/lib/google";
import { CONTACT } from "@/lib/legal";
import { closeAccount, confirmEmail, confirmReset, errorText, login, reportIssue, startEmail, startReset, toast, useStore } from "@/lib/store";
import { useTerms } from "./Terms";
import { Field, Sheet, onLongPaste } from "./ui";

/** Google's own mark, in its own colours, as its branding rules ask. */
const GoogleMark = () => <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" /><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" /><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" /><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" /></svg>;

export function GoogleButton({ agreed, onDone, onError }: { agreed: () => boolean; onDone: () => void | Promise<void>; onError: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  async function go() {
    if (!agreed()) return;
    setBusy(true); onError("");
    try { if (await signInWithGoogle(() => setBusy(false))) { setBusy(true); await onDone(); } } catch (e) { onError(errorText(e)); }
    setBusy(false);
  }
  return <button type="button" className="btn btn-google" onClick={go} disabled={busy} aria-busy={busy}><GoogleMark />{t("Continue with Google")}</button>;
}

type View = "main" | "trouble" | "issue" | "signin" | "signup" | "code" | "forgot" | "reset";
const TITLE: Record<View, string> = { main: m("Sign in or join"), trouble: m("Trouble signing in?"), issue: m("Report an issue"), signin: m("Sign in with email"), signup: m("Create an account"), code: m("Check your email"), forgot: m("Forgot password"), reset: m("Choose a new password") };

export function AuthSheet({ onClose, at }: { onClose: () => void; at?: "trouble" }) {
  const options = useStore((s) => s.signIn);
  const google = googleReady(options);
  const [view, setView] = useState<View>(google ? at ?? "main" : "signin");
  const [f, setF] = useState({ email: "", password: "", code: "", message: "", contact: "" });
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { tick, agreed } = useTerms();
  const go = (v: View) => { setView(v); setError(""); };
  const put = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((o) => ({ ...o, [k]: e.target.value }));
  const back: Partial<Record<View, View>> = { trouble: "main", issue: google ? "trouble" : "signin", ...(google ? { signin: "trouble", signup: "trouble" } : { signup: "signin" }), code: "signup", forgot: "signin", reset: "forgot" };

  const run = (work: () => Promise<unknown>) => async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    try { await work(); } catch (err) { setError(errorText(err)); }
    setBusy(false);
  };
  const submit = {
    signin: run(async () => { await login(f.email, f.password); onClose(); }),
    signup: run(async () => { if (!agreed()) return; await startEmail(f.email, f.password); setF((o) => ({ ...o, code: "" })); go("code"); }),
    code: run(async () => { await confirmEmail(f.email, f.code); toast(t("Your email is confirmed.")); onClose(); }),
    forgot: run(async () => { await startReset(f.email); setF((o) => ({ ...o, code: "", password: "" })); go("reset"); }),
    reset: run(async () => { await confirmReset(f.email, f.code, f.password); toast(t("Your new password is set.")); onClose(); }),
    issue: run(async () => { await reportIssue(f.message, f.contact); toast(t("Thank you. We'll look into it.")); onClose(); }),
  };

  const email = <Field label={t("Email")}>{(p) => <input {...p} type="email" autoComplete="email" inputMode="email" autoCapitalize="none" required maxLength={LIMITS.email} value={f.email} onChange={put("email")} />}</Field>;
  const pass = (fresh: boolean) => <>
    <Field label={fresh && view === "reset" ? t("New password") : t("Password")} hint={fresh ? t("At least 10 characters") : undefined}>{(p) => <input {...p} type={show ? "text" : "password"} autoComplete={fresh ? "new-password" : "current-password"} required minLength={fresh ? 10 : 1} maxLength={LIMITS.password} value={f.password} onChange={put("password")} />}</Field>
    <label className="tick"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />{t("Show password")}</label>
  </>;
  const code = <Field label={t("6-digit code")} hint={t("It works for 15 minutes. Look in spam if you don't see it.")}>{(p) => <input {...p} className="code-input" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={f.code} onChange={(e) => setF((o) => ({ ...o, code: e.target.value.replace(/\D/g, "") }))} />}</Field>;
  const problem = error && <p className="field-error" role="alert">{error}</p>;
  const button = (text: string) => <button type="submit" className="btn" disabled={busy} aria-busy={busy}>{busy ? t("One moment") : text}</button>;

  return (
    <Sheet title={t(TITLE[view])} onClose={onClose}>
      {back[view] && <button type="button" className="btn-text auth-back" onClick={() => go(back[view]!)}><ArrowLeft size={18} />{t("Back")}</button>}
      {view === "main" && <div className="stack auth-main">
        <p>{t("Keep your conversations on any phone, with more messages each day.")}</p>
        {tick}
        <GoogleButton agreed={agreed} onDone={onClose} onError={setError} />
        {problem}
        <button type="button" className="auth-small" onClick={() => go("trouble")}>{t("Trouble signing in?")}</button>
      </div>}
      {view === "trouble" && <div className="stack auth-main">
        <p>{t("Tell us what happened and we'll fix it. If you can't wait, there's another way in.")}</p>
        <button type="button" className="btn btn-big" onClick={() => go("issue")}>{t("Report an issue")}</button>
        {options?.email !== false && <button type="button" className="auth-small" onClick={() => go("signin")}>{t("Sign in with another method")}</button>}
      </div>}
      {view === "issue" && <form className="stack" onSubmit={submit.issue}>
        <Field label={t("What happened?")} room={[f.message.length, LIMITS.issue]}>{(p) => <textarea {...p} rows={4} maxLength={LIMITS.issue} onPaste={onLongPaste(LIMITS.issue)} required minLength={5} value={f.message} onChange={put("message")} />}</Field>
        <Field label={t("Email or phone, if you'd like a reply")} hint={t("Optional")}>{(p) => <input {...p} maxLength={LIMITS.contact} autoComplete="email" value={f.contact} onChange={put("contact")} />}</Field>
        {problem}{button(t("Send"))}
      </form>}
      {view === "signin" && <form className="stack" onSubmit={submit.signin}>
        {email}{pass(false)}{problem}{button(t("Sign in"))}
        <div className="auth-swap"><button type="button" className="link" onClick={() => go("signup")}>{t("Create an account")}</button><button type="button" className="link" onClick={() => go("forgot")}>{t("Forgot password")}</button>{!google && <button type="button" className="link" onClick={() => go("issue")}>{t("Report an issue")}</button>}</div>
      </form>}
      {view === "signup" && <form className="stack" onSubmit={submit.signup}>
        <p className="quiet">{t("We'll send a code to this address to confirm it's yours.")}</p>
        {email}{pass(true)}{tick}{problem}{button(t("Send me a code"))}
        <div className="auth-swap"><button type="button" className="link" onClick={() => go("signin")}>{t("I have an account")}</button></div>
      </form>}
      {view === "code" && <form className="stack" onSubmit={submit.code}>
        <p>{t("We sent a code to {email}.", { email: f.email })}</p>
        {code}{problem}{button(t("Confirm"))}
        <div className="auth-swap"><button type="button" className="link" disabled={busy} onClick={run(async () => { await startEmail(f.email, f.password); toast(t("A new code is on its way.")); })}>{t("Send a new code")}</button></div>
      </form>}
      {view === "forgot" && <form className="stack" onSubmit={submit.forgot}>
        <p className="quiet">{t("If there's an account with this email, we'll send it a code.")}</p>
        {email}{problem}{button(t("Send me a code"))}
      </form>}
      {view === "reset" && <form className="stack" onSubmit={submit.reset}>{code}{pass(true)}{problem}{button(t("Set new password"))}</form>}
    </Sheet>
  );
}

export function DeleteSheet({ onClose }: { onClose: () => void }) {
  const needsPassword = useStore((s) => s.user?.hasPassword);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function go() { setBusy(true); setError(""); try { await closeAccount(needsPassword ? password : undefined); toast(t("Your account is closed.")); } catch (e) { setError(errorText(e)); setBusy(false); } }
  return (
    <Sheet title={t("Delete your account?")} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); go(); }}>
        <p>{t("You'll be signed out everywhere, and you won't be able to open this account, its conversations or Anka's notes again.")}</p>
        <p className="quiet">{t("We keep a copy of the data, encrypted and out of use. To have it erased completely, write to us. You may want to export it first.")} <a href={`mailto:${CONTACT}?subject=Erase%20my%20data`}>{CONTACT}</a></p>
        {needsPassword && <Field label={t("Your password")} error={error}>{(p) => <input {...p} type="password" autoComplete="current-password" required maxLength={LIMITS.password} value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>}
        {!needsPassword && error && <p className="field-error" role="alert">{error}</p>}
        <button type="submit" className="btn btn-danger" disabled={busy}>{busy ? t("Deleting") : t("Delete my account")}</button>
        <button type="button" className="btn btn-quiet" onClick={onClose}>{t("Keep my account")}</button>
      </form>
    </Sheet>
  );
}
