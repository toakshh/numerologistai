// Checks a Google sign-in. The app hands over the signed token Google gave it;
// everything we believe about the person comes from verifying that here.

import { OAuth2Client } from "google-auth-library";
import { config } from "./config.js";

let client = new OAuth2Client();
export const setGoogleClient = (c) => { client = c; }; // tests only

/** Returns { sub, email, name } or null if the token isn't valid for this app. */
export async function verifyGoogle(idToken) {
  if (!config.googleClientIds.length) return null;
  try {
    const p = (await client.verifyIdToken({ idToken, audience: config.googleClientIds })).getPayload();
    if (!p?.sub || !p.email || p.email_verified !== true) return null;
    return { sub: p.sub, email: p.email.toLowerCase(), name: p.name ?? "" };
  } catch (e) { console.warn("google", e.message.slice(0, 120)); return null; }
}
