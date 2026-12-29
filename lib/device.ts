// The bridge to the phone. Every call is safe on the web, where it does the
// nearest equivalent or nothing.

import { Capacitor } from "@capacitor/core";

export const isNative = Capacitor.isNativePlatform();
export const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const quiet = <T,>(p: Promise<T>) => p.catch(() => undefined);

/** Keystore on Android, Keychain on iOS. localStorage only in a browser. */
export const vault = {
  async get<T>(key: string): Promise<T | null> {
    try {
      if (!isNative) return JSON.parse(localStorage.getItem(`nai.${key}`) ?? "null");
      const { SecureStorage } = await import("@aparajita/capacitor-secure-storage");
      return (await SecureStorage.get(`nai.${key}`)) as T | null;
    } catch { return null; }
  },
  async set(key: string, value: unknown) {
    try {
      if (!isNative) return localStorage.setItem(`nai.${key}`, JSON.stringify(value));
      const { SecureStorage } = await import("@aparajita/capacitor-secure-storage");
      await SecureStorage.set(`nai.${key}`, value as never);
    } catch { /* Storage full or blocked: the session still works until the app closes. */ }
  },
  async remove(key: string) {
    try {
      if (!isNative) return localStorage.removeItem(`nai.${key}`);
      const { SecureStorage } = await import("@aparajita/capacitor-secure-storage");
      await SecureStorage.remove(`nai.${key}`);
    } catch { /* already gone */ }
  },
};

/**
 * The identifier the phone gives this one app. On Android it survives
 * reinstalling and changes on a factory reset. On iPhone we keep it in the
 * Keychain, which does the same. It says nothing about the person, and the
 * server only ever stores a scrambled form of it.
 */
export async function deviceHeaders(): Promise<Record<string, string>> {
  try {
    const platform = Capacitor.getPlatform();
    if (!isNative) {
      let id = await vault.get<string>("device");
      if (!id) { id = crypto.randomUUID(); await vault.set("device", id); }
      return { "X-Device": id, "X-Device-Info": "web" };
    }
    const { Device } = await import("@capacitor/device");
    const [{ identifier }, info] = await Promise.all([Device.getId(), Device.getInfo()]);
    let id = identifier;
    if (platform === "ios") { id = (await vault.get<string>("device")) ?? identifier; await vault.set("device", id); }
    return { "X-Device": id, "X-Device-Info": `${platform}, ${info.model.toLowerCase().startsWith(info.manufacturer.toLowerCase()) ? "" : `${info.manufacturer} `}${info.model}`.replace(/[^\x20-\x7e]/g, "").slice(0, 80) };
  } catch { return {}; }
}

export async function tap(kind: "light" | "select" | "done" = "select") {
  if (!isNative) return;
  const { Haptics, ImpactStyle, NotificationType } = await import("@capacitor/haptics");
  await quiet(kind === "done" ? Haptics.notification({ type: NotificationType.Success }) : kind === "light" ? Haptics.impact({ style: ImpactStyle.Light }) : Haptics.selectionChanged());
}

/** Light status icons over the brand field and in dark mode; the navigation bar follows the appearance. */
export async function systemBars(topIsDark: boolean, dark: boolean) {
  if (!isNative) return;
  const { SystemBars, SystemBarsStyle, SystemBarType } = await import("@capacitor/core");
  await quiet(SystemBars.setStyle({ bar: SystemBarType.StatusBar, style: topIsDark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }));
  await quiet(SystemBars.setStyle({ bar: SystemBarType.NavigationBar, style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }));
}

export async function share(text: string) {
  if (isNative) { const { Share } = await import("@capacitor/share"); await quiet(Share.share({ text })); return true; }
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

// --- system Back: the newest open layer gets it first ---

type Handler = () => void;
const layers: Handler[] = [];
export function onBack(handler: Handler) {
  layers.push(handler);
  return () => { const i = layers.lastIndexOf(handler); if (i >= 0) layers.splice(i, 1); };
}

export async function startNative(fallback: () => boolean) {
  if (!isNative) return;
  const [{ App }, { SplashScreen }] = await Promise.all([import("@capacitor/app"), import("@capacitor/splash-screen")]);
  await App.addListener("backButton", () => {
    const top = layers.at(-1);
    if (top) top(); else if (!fallback()) App.exitApp();
  });
  const { Keyboard } = await import("@capacitor/keyboard");
  await quiet(Keyboard.addListener("keyboardWillShow", () => document.documentElement.classList.add("typing")));
  await quiet(Keyboard.addListener("keyboardWillHide", () => document.documentElement.classList.remove("typing")));
  // Tell the over-the-air updater this build started properly, so it isn't rolled back.
  try { const { CapacitorUpdater } = await import("@capgo/capacitor-updater"); await CapacitorUpdater.notifyAppReady(); } catch { /* not installed in this build */ }
  await quiet(SplashScreen.hide({ fadeOutDuration: 250 }));
}
