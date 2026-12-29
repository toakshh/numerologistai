// Notifications on the phone, through Firebase. Only ever turned on by the
// person, and only in builds that carry the project's google-services.json:
// without it Firebase stops the app when it is asked for an address.

import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { api } from "./api";
import { isNative, tap } from "./device";
import { m, t } from "./i18n";
import { get, loadInbox, openNotice, set, toast, whenLeaving } from "./store";

type Granted = { receive: "prompt" | "prompt-with-rationale" | "granted" | "denied" };
type Note = { title?: string; data?: { inbox?: string; open?: string } };
type Plugin = {
  checkPermissions(): Promise<Granted>; requestPermissions(): Promise<Granted>; getToken(): Promise<{ token: string }>; deleteToken(): Promise<void>; removeAllDeliveredNotifications(): Promise<void>;
  createChannel(o: { id: string; name: string; description: string; importance: number }): Promise<void>;
  addListener(e: "notificationReceived", fn: (x: { notification: Note }) => void): Promise<PluginListenerHandle>;
  addListener(e: "notificationActionPerformed", fn: (x: { notification: Note }) => void): Promise<PluginListenerHandle>;
  addListener(e: "tokenReceived", fn: (x: { token: string }) => void): Promise<PluginListenerHandle>;
};
// The package's own web half needs the whole Firebase library, so only its native half is used.
const phone = registerPlugin<Plugin>("FirebaseMessaging");
const built = isNative && process.env.NEXT_PUBLIC_PUSH === "1" && Capacitor.isPluginAvailable("FirebaseMessaging");

const KEY = "nai.push";
const wish = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const keepWish = (v: "on" | "off") => { try { localStorage.setItem(KEY, v); } catch { /* private mode */ } };

let sent = "";
async function register(token?: string) {
  const user = get().user; if (!user) return;
  const mine = token ?? (await phone.getToken()).token;
  if (sent === `${user.id} ${mine}`) return;
  await api("/api/me/push", "POST", { token: mine, platform: Capacitor.getPlatform() });
  sent = `${user.id} ${mine}`;
}
async function forget() {
  if (!built || !sent) return;
  const token = sent.slice(sent.indexOf(" ") + 1); sent = "";
  await api("/api/me/push", "DELETE", { token }).catch(() => {});
}

/** "none" here, "new" (never asked), "on", "off", or "blocked" in the phone's settings. */
async function look() {
  if (!built || !get().pushOpen) return set({ push: "none" });
  const { receive } = await phone.checkPermissions();
  set({ push: receive === "denied" ? "blocked" : wish() === "on" && receive === "granted" ? "on" : wish() ? "off" : "new" });
}
export async function turnOn() {
  const { receive } = await phone.requestPermissions();
  if (receive !== "granted") { keepWish("off"); set({ push: receive === "denied" ? "blocked" : "off" }); return; }
  if (Capacitor.getPlatform() === "android") await phone.createChannel({ id: "anka", name: t(m("Notes from Anka")), description: t(m("Your day, and news about the app")), importance: 4 }).catch(() => {});
  await register();
  keepWish("on"); tap("done"); set({ push: "on" });
}
export async function turnOff() { keepWish("off"); set({ push: "off" }); await forget(); await phone.deleteToken().catch(() => {}); }
export const notNow = () => { keepWish("off"); set({ push: "off" }); };

let listening = false;
/** Runs when the app opens, comes back, or someone signs in: keeps the server's idea of this phone right. */
export async function keepPush() {
  if (!get().user) return;
  await look();
  if (!built) return;
  if (!listening) {
    listening = true;
    whenLeaving(forget);
    // The app is open: no need to ring, just say it arrived.
    await phone.addListener("notificationReceived", ({ notification: n }) => { loadInbox(); if (n.title) toast(n.title); });
    await phone.addListener("notificationActionPerformed", ({ notification: n }) => openNotice(n.data?.inbox, n.data?.open));
    await phone.addListener("tokenReceived", ({ token }) => { if (get().push === "on") register(token).catch(() => {}); });
  }
  if (get().push === "on") await register().catch(() => {}); // offline: next time
}
