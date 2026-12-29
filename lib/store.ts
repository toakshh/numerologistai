// App state: one small external store, no library.

import { useSyncExternalStore } from "react";
import { buildChart, todayIn } from "@engine";
import { api, ApiError, setDevice, setToken, whenExpired, whenTerms } from "./api";
import { currentLang, langOf, loadLanguage, t, type Lang } from "./i18n";
import type { Details } from "./exif";
import { deviceHeaders, isNative, timeZone, vault } from "./device";

export type Tradition = "indian" | "western";
export type Person = {
  id: string; fullName: string; callName?: string; dob: string; gender?: "male" | "female" | "other"; relation?: string; place?: string; work?: string;
  relationship?: string; focus?: string; note?: string; tradition: Tradition; isSelf: boolean; memoryOn: boolean; palm?: Palm;
};
/** What was seen in someone's hands, as choices from fixed lists. Never a photo. */
export type Palm = { hands: Record<"left" | "right", Record<string, string>>; writes: "left" | "right"; at: number };
export type Draft = Omit<Person, "id" | "isSelf" | "memoryOn" | "palm"> & { isSelf?: boolean; memoryOn?: boolean };
export type User = { id: string; email: string | null; guest: boolean; createdAt: number; lang: Lang; hasPassword: boolean; termsOk: boolean };
export type Notice = { id: string; title: string; body: string; picture: string | null; open: "inbox" | Tab; at: number; seen: boolean };
export type SignIn = { google: { web: string; ios: string | null } | null; email: boolean };
export type Left = { chat: number; reading: number; resetsAt: number };
export type Topic = { id: string; title: string; line: string; access: "everyone" | "members" | "soon" };
export type Tab = "today" | "anka" | "numbers" | "you";
export type Theme = "system" | "light" | "dark";
export type Chart = ReturnType<typeof buildChart>;

type State = {
  phase: "boot" | "welcome" | "app" | "back"; user: User | null; people: Person[]; activeId: string | null; left: Left | null;
  topics: Topic[]; notice: string; signIn: SignIn | null; guestsAllowed: boolean; palms: boolean; tab: Tab; theme: Theme; lang: Lang; today: string; ask: string | null; accepted: boolean;
  inbox: Notice[] | null; /** null: this server is older than the app and has no notifications. */
  unread: number | null; inboxOpen: boolean; pushOpen: boolean; push: "none" | "new" | "on" | "off" | "blocked"; toast: { text: string; key: number } | null;
};
let state: State = { phase: "boot", user: null, people: [], activeId: null, left: null, topics: [], notice: "", signIn: null, guestsAllowed: true, palms: false, tab: "today", theme: "system", lang: "en", today: todayIn(timeZone()), ask: null, accepted: false, inbox: null, unread: null, inboxOpen: false, pushOpen: false, push: "none", toast: null };
const listeners = new Set<() => void>();
export function set(patch: Partial<State>) { state = { ...state, ...patch }; listeners.forEach((l) => l()); }
export const get = () => state;
export function useStore<T>(pick: (s: State) => T): T {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => pick(state), () => pick(state));
}

export const activePerson = (s: State = state) => s.people.find((p) => p.id === s.activeId) ?? s.people[0];
export const selfPerson = (s: State = state) => s.people.find((p) => p.isSelf);
export const nameOf = (p: Pick<Person, "fullName" | "callName">) => (p.callName || p.fullName).trim().split(/\s+/)[0];

const charts = new Map<string, Chart>();
export function chartOf(p: Pick<Person, "fullName" | "callName" | "dob" | "gender" | "tradition">, today = state.today): Chart {
  const key = [p.fullName, p.callName, p.dob, p.gender, p.tradition, today].join("|");
  let c = charts.get(key);
  if (!c) { c = buildChart(p, today); if (charts.size > 40) charts.clear(); charts.set(key, c); }
  return c;
}

let toastKey = 0;
export const toast = (text: string) => set({ toast: { text, key: ++toastKey } });
export const errorText = (e: unknown) => (e instanceof ApiError ? e.message : t("Something went wrong. Try again."));

// --- session ---

type Session = { token: string; user: User };
let current: string | null = null; // this tab's token
async function keep(session: Session) { setToken(current = session.token); set({ user: session.user }); await vault.set("session", session); }
const cachePeople = () => vault.set("people", { people: state.people, activeId: state.activeId });

async function forget() {
  setToken(current = null);
  await Promise.all([vault.remove("session"), vault.remove("people")]);
  set({ phase: "welcome", user: null, people: [], activeId: null, left: null, tab: "today", ask: null, accepted: false, inbox: null, unread: null, inboxOpen: false });
}

/** Changes the app's language, and Anka's. Kept on the phone and with the account. */
export async function setLanguage(lang: Lang) {
  await loadLanguage(lang);
  try { localStorage.setItem("nai.lang", lang); } catch { /* private mode */ }
  set({ lang });
  if (state.user && state.user.lang !== lang) { set({ user: { ...state.user, lang } }); await api("/api/me", "PATCH", { lang }).catch(() => {}); }
}
async function startLanguage() {
  let saved: string | null = null;
  try { saved = localStorage.getItem("nai.lang"); } catch { /* private mode */ }
  if (saved && langOf(saved) !== "en") { await loadLanguage(langOf(saved) as Lang).catch(() => {}); set({ lang: currentLang() }); }
}

/** Tabs share one session. If another tab has since signed in or out, follow it instead of undoing it. */
function followOtherTabs(mine: () => string | null) {
  if (isNative) return;
  addEventListener("storage", (e) => { if (e.key === "nai.session" && ((JSON.parse(e.newValue ?? "null") as Session | null)?.token ?? null) !== mine()) location.reload(); });
}
async function expired() {
  const saved = isNative ? null : await vault.get<Session>("session");
  if (saved && saved.token !== current) return location.reload();
  await forget(); toast(t("Please sign in again."));
}

export async function boot() {
  // This is Google's window, back with an answer. See lib/google.ts.
  if (document.documentElement.dataset.google) { await startLanguage(); return void setTimeout(() => set({ phase: "back" }), 1500); }
  whenExpired(expired);
  followOtherTabs(() => current);
  whenTerms(() => { if (state.user) set({ user: { ...state.user, termsOk: false }, accepted: false }); });
  const [device, , session, cached] = await Promise.all([deviceHeaders(), startLanguage(), vault.get<Session>("session"), vault.get<{ people: Person[]; activeId: string }>("people")]);
  setDevice(device);
  loadStatus();
  if (!session) return set({ phase: "welcome" });
  setToken(current = session.token);
  // Open straight away from the last known profile. Numbers need no network.
  if (cached?.people.length) set({ phase: "app", user: session.user, people: cached.people, activeId: cached.activeId });
  try { await refresh(); } catch (e) { if (!cached?.people.length && (e as ApiError).code !== "signin") { set({ phase: "welcome" }); toast(errorText(e)); } }
}
export async function loadStatus() { try { const s = await api("/api/status"); set({ topics: s.topics, signIn: s.signIn, guestsAllowed: s.guestsAllowed, palms: Boolean(s.palms), pushOpen: Boolean(s.push), notice: s.open ? "" : s.notice || "Anka is resting for a little while. Please come back soon." }); } catch { /* shown when they try to talk */ } }

export async function refresh() {
  const me = await api<{ user: User; people: Person[]; left: Left; unread?: number }>("/api/me");
  const activeId = me.people.some((p) => p.id === state.activeId) ? state.activeId : me.people[0]?.id ?? null;
  set({ user: me.user, people: me.people, left: me.left, unread: me.unread ?? null, activeId, phase: me.people.length ? "app" : "welcome" });
  await cachePeople();
  // Signing in on another phone brings the language along.
  if (me.user.lang && me.user.lang !== state.lang) await setLanguage(me.user.lang);
}

/** Saves the first profile, as a guest unless they've already signed in. */
export async function begin(draft: Draft) {
  if (!state.user) { const s = await api<Session & { left: Left }>("/api/guest", "POST", joining()); await keep(s); set({ left: s.left }); }
  // Someone returning may already have a profile of their own on this account.
  if (!state.people.some((p) => p.isSelf)) await api("/api/people", "POST", { ...draft, isSelf: true, tz: timeZone() });
  await refresh();
}
/** Whether they ticked the box. The server refuses a new account without it. */
const joining = () => ({ accepted: state.accepted, lang: state.lang, tz: timeZone() });
export async function acceptTerms() { const { user } = await api<{ user: User }>("/api/me/terms", "POST", { accepted: state.accepted }); set({ user }); }
/** Takes up a session that has just been given, whichever way they signed in. */
async function arrive(session: Session) { await keep(session); set({ activeId: null }); await refresh(); }
export async function googleSession(idToken: string) { await arrive(await api<Session>("/api/auth/google", "POST", { idToken, ...joining() })); }
export async function login(email: string, password: string) { await arrive(await api<Session>("/api/auth/login", "POST", { email, password })); }
export const startEmail = (email: string, password: string) => api("/api/auth/email/start", "POST", { email, password, ...joining() });
export async function confirmEmail(email: string, code: string) { await arrive(await api<Session>("/api/auth/email/confirm", "POST", { email, code, ...joining() })); }
export const startReset = (email: string) => api("/api/auth/reset/start", "POST", { email, lang: state.lang });
export async function confirmReset(email: string, code: string, password: string) { await arrive(await api<Session>("/api/auth/reset/confirm", "POST", { email, code, password })); }
export const reportIssue = (message: string, contact: string) => api("/api/issues", "POST", { message, contact: contact || undefined, lang: state.lang });
let leaving = async () => {};
/** Runs before signing out, while the server still knows who this is. */
export const whenLeaving = (fn: () => Promise<void>) => { leaving = fn; };
export async function logout() { await leaving(); await api("/api/auth/logout", "POST").catch(() => {}); await forget(); }
export async function closeAccount(password?: string) { await api("/api/me/close", "POST", { password }); await forget(); }

// --- notifications ---

const count = (inbox: Notice[]) => set({ inbox, unread: inbox.filter((x) => !x.seen).length });
export async function loadInbox() { if (state.unread === null) return []; const { items } = await api<{ items: Notice[] }>("/api/inbox"); count(items); return items; }
export async function seeInbox(ids?: string[]) {
  if (state.inbox) count(state.inbox.map((x) => (!ids || ids.includes(x.id) ? { ...x, seen: true } : x)));
  const { unread } = await api<{ unread: number | null }>("/api/inbox/seen", "POST", ids ? { ids } : {}).catch(() => state);
  set({ unread });
}
/** Goes where a notification points, whether it was tapped here or on the lock screen. */
export function openNotice(id?: string, open?: string) {
  const tab = ["today", "anka", "numbers", "you"].find((x) => x === open) as Tab | undefined;
  if (state.user && id) seeInbox([id]);
  set(tab ? { tab, inboxOpen: false } : { inboxOpen: true });
}

// --- people ---

export async function addPerson(draft: Draft) {
  const { person } = await api<{ person: Person }>("/api/people", "POST", { ...draft, isSelf: false, tz: timeZone() });
  set({ people: [...state.people, person], activeId: person.id }); await cachePeople(); return person;
}
export async function editPerson(id: string, patch: Partial<Draft>) {
  const { person } = await api<{ person: Person }>(`/api/people/${id}`, "PATCH", { ...patch, tz: timeZone() });
  set({ people: state.people.map((p) => (p.id === id ? person : p)) }); await cachePeople();
}
/** Fingertips are already blurred when a photo gets here. See lib/photo.ts. */
export async function sendPalms(id: string, photos: { left: string; right: string; writes: "left" | "right"; details: Record<"left" | "right", Details> }) {
  const { person, left } = await api<{ person: Person; left: Left }>(`/api/people/${id}/palm`, "POST", { ...photos, agreed: true });
  set({ people: state.people.map((p) => (p.id === id ? person : p)), left }); await cachePeople();
}
export async function forgetPalms(id: string) {
  await api(`/api/people/${id}/palm`, "DELETE");
  set({ people: state.people.map((p) => (p.id === id ? { ...p, palm: undefined } : p)) }); await cachePeople();
}
export async function removePerson(id: string) {
  await api(`/api/people/${id}`, "DELETE");
  const people = state.people.filter((p) => p.id !== id);
  set({ people, activeId: state.activeId === id ? people[0]?.id ?? null : state.activeId }); await cachePeople();
}
export function choosePerson(id: string) { set({ activeId: id }); cachePeople(); }

/** Take a question to Anka from anywhere in the app. */
export const askAnka = (ask: string) => set({ tab: "anka", ask });

// --- appearance ---

const media = () => matchMedia("(prefers-color-scheme: dark)");
export const isDark = () => (state.theme === "system" ? media().matches : state.theme === "dark");
function paint() { document.documentElement.dataset.theme = isDark() ? "dark" : "light"; }
export function startTheme() {
  try { const t = localStorage.getItem("nai.theme"); if (t === "light" || t === "dark") set({ theme: t }); } catch { /* private mode */ }
  paint();
  const m = media(); m.addEventListener("change", paint);
  return () => m.removeEventListener("change", paint);
}
export function setTheme(theme: Theme) { set({ theme }); try { localStorage.setItem("nai.theme", theme); } catch { /* private mode */ } paint(); }
export const refreshDay = () => { const today = todayIn(timeZone()); if (today !== state.today) set({ today }); };
