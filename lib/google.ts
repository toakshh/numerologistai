// Google sign-in: the phone's own account picker on Android and iPhone, a
// Google window on the web. We only ever receive a signed token, which the
// server checks. No password or contact list passes through here.

import { ApiError } from "./api";
import { isNative } from "./device";
import { GOOGLE_CHANNEL, GOOGLE_STATE } from "./google-window";
import { m } from "./i18n";
import { get, googleSession, type SignIn } from "./store";

let ready: string | null = null;
export const googleReady = (o: SignIn | null | undefined) => Boolean(o?.google?.web);

/** What the token says about itself. Only the server decides whether to believe it. */
const nonceOf = (token: string) => { try { return JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).nonce as string; } catch { return null; } };

let forgetLast = () => {};
/** Must be called straight from a click, or the browser blocks the window. */
function askInWindow(clientId: string, onShut: () => void): Promise<string | null> {
  forgetLast();
  const state = GOOGLE_STATE + crypto.randomUUID(), nonce = crypto.randomUUID();
  const ask = new URLSearchParams({ client_id: clientId, redirect_uri: location.origin + location.pathname, response_type: "id_token", scope: "openid email profile", prompt: "select_account", state, nonce });
  const w = 500, h = 640;
  const opened = window.open(`https://accounts.google.com/o/oauth2/v2/auth?${ask}`, "nai-google", `popup,width=${w},height=${h},left=${Math.round(screenX + (outerWidth - w) / 2)},top=${Math.round(screenY + (outerHeight - h) / 2)}`);
  if (!opened) return Promise.reject(new ApiError(m("Your browser blocked the Google window. Allow pop-ups for this page and try again."), "popup"));
  return new Promise((resolve, reject) => {
    const channel = new BroadcastChannel(GOOGLE_CHANNEL);
    // Google can cut the tie between the two windows, which looks the same as
    // closing. So the button comes back, but a late answer is still taken.
    const watch = setInterval(() => { if (opened.closed) { clearInterval(watch); onShut(); } }, 700);
    forgetLast = () => { clearInterval(watch); channel.close(); };
    channel.onmessage = ({ data }) => {
      if (data?.state !== state) return;
      channel.postMessage({ got: state });
      forgetLast();
      if (data.idToken && nonceOf(data.idToken) === nonce) resolve(data.idToken);
      else if (data.error === "access_denied") resolve(null);
      else reject(new ApiError(m("Google didn't finish signing you in. Try again."), "google"));
    };
  });
}

async function askOnPhone(ids: NonNullable<SignIn["google"]>): Promise<string | null> {
  const { SocialLogin } = await import("@capgo/capacitor-social-login");
  if (ready !== ids.web) {
    await SocialLogin.initialize({ google: { webClientId: ids.web, ...(ids.ios ? { iOSClientId: ids.ios, iOSServerClientId: ids.web } : {}), mode: "online" } });
    ready = ids.web;
  }
  try {
    const { result } = await SocialLogin.login({ provider: "google", options: {} });
    return "idToken" in result ? result.idToken ?? null : null;
  } catch (e) {
    if (/cancel|closed|dismiss/i.test(String((e as Error)?.message))) return null;
    throw e;
  }
}

/** True when signed in, false when the person backed out. onShut runs if they close Google's window. */
export async function signInWithGoogle(onShut: () => void): Promise<boolean> {
  const ids = get().signIn?.google;
  if (!ids) return false;
  const idToken = await (isNative ? askOnPhone(ids) : askInWindow(ids.web, onShut));
  if (!idToken) return false;
  await googleSession(idToken);
  return true;
}
