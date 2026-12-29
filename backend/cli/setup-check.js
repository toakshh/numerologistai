// Tries every service the app depends on and says, in plain words, what works,
// what is missing and where to get it. Never prints a secret.
//   npm run setup:check                       check everything
//   npm run setup:check -- you@example.com    and send one real test email

import fs from "node:fs";
import path from "node:path";
import { ROOT, isProd, config } from "../config.js";
import { clientFor } from "../brain/adapters.js";
import { connection, describe } from "../brain/providers.js";
import { closeDb, connect } from "../db.js";
import { checkMail } from "../mail.js";
import { canPush, push } from "../push.js";
import { getSettings } from "../settings.js";

const to = process.argv[2], rows = [];
const add = (ok, name, says) => rows.push([ok, name, says]);
const tidy = (e) => String(e?.message ?? e).replace(/:\/\/[^@\s]+@/g, "://<hidden>@").replace(/sk-[\w-]+/g, "<key>").split("\n")[0].slice(0, 170);
const env = process.env;

let db = false;
try { await connect(); db = true; add(config.mongoUri ? "ok" : "todo", "Database", config.mongoUri ? "Connected to MongoDB." : "Using a local file. Fine for trying things out. For real users set MONGODB_URI (a free cluster at mongodb.com/atlas is enough to start)."); } catch (e) { add("bad", "Database", `MONGODB_URI is set but can't be reached: ${tidy(e)}. In Atlas, check the password and allow your server's address under Network Access.`); }

add(env.DATA_KEY ? "ok" : "todo", "Encryption key", env.DATA_KEY ? "Set. Keep a copy somewhere safe, away from the database." : "Using a development key. For real users set DATA_KEY once and never change it: openssl rand -base64 32");

if (db) {
  const s = await getSettings(), need = [...new Set([s.chatModel, s.readingModel, s.notesModel, s.backupModel, s.palmModel, s.palmCheckModel].map((m) => m.split("/")[0]))], have = await describe();
  for (const id of need) {
    const p = have.find((x) => x.id === id);
    if (!p?.key && !p?.keyless) { add("todo", `AI: ${p?.name ?? id}`, `No key. Add ${p?.env ?? "one"} here, or in the admin console under AI.`); continue; }
    try { const c = await connection(id); if (c.speaks === "anthropic") await clientFor(c).models.list({ limit: 1 }); else await clientFor(c).models.list(); add("ok", `AI: ${p.name}`, "The key works."); } catch (e) { add("bad", `AI: ${p.name}`, `The key was refused or the service can't be reached: ${tidy(e)}`); }
  }
}

if (!config.smtp) add("todo", "Email", "Not set, so codes are only printed in this terminal. Fill in SMTP_USER and SMTP_PASS from app.brevo.com/settings/keys/smtp, then run this again.");
else if (/numerologistai\.app|yourdomain/.test(config.mailFrom) && !env.MAIL_FROM) add("todo", "Email", "Set MAIL_FROM to an address you have verified with your email service, such as: Numerologist AI <hello@yourdomain.com>");
else try { await checkMail(to); add("ok", "Email", to ? "Signed in, and a test message was accepted. If it doesn't arrive, MAIL_FROM is probably not a verified sender." : "Signed in to the email service. Add your address to this command to send a real test."); } catch (e) { add("bad", "Email", `${tidy(e)}. For Brevo, SMTP_USER is the "Login" on its SMTP page, and SMTP_PASS is an SMTP key, not an API key.`); }

const ids = config.googleClientIds;
if (!ids.length) add("todo", "Google sign-in", "GOOGLE_CLIENT_IDS is empty, so the app shows email sign-in instead. See the README, \"Google sign-in\".");
else if (!ids.every((x) => /^\d+-[\w]+\.apps\.googleusercontent\.com$/.test(x))) add("bad", "Google sign-in", "That doesn't look like a client ID. It ends in .apps.googleusercontent.com, and it isn't the client secret.");
else add("ok", "Google sign-in", "The web client ID is set. Whether a phone can sign in also depends on the Android client ID and its SHA-1: try it on a phone.");

const appKey = fs.existsSync(path.join(ROOT, "../android/app/google-services.json"));
if (!env.FIREBASE_SERVICE_ACCOUNT) add("todo", "Phone notifications", "FIREBASE_SERVICE_ACCOUNT is empty, so notifications only appear inside the app. See the README, \"Notifications\".");
else if (!canPush()) add("bad", "Phone notifications", "FIREBASE_SERVICE_ACCOUNT can't be read. It should be the path of the JSON file Firebase gave you, or its contents.");
else try {
  // A made-up phone: Google checks our key first, then says it doesn't know the phone.
  const said = await push("setup-check-not-a-real-phone-token", { title: "Test", body: "Test", tag: "check", data: {} }, { dry: true });
  if (said === "failed") add("bad", "Phone notifications", "Firebase couldn't be reached. Try again."); else add(appKey ? "ok" : "todo", "Phone notifications", appKey ? "Firebase accepts the server's key, and the Android app has its own file." : "Firebase accepts the server's key. The Android app still needs android/app/google-services.json, then a new build.");
} catch (e) { add("bad", "Phone notifications", tidy(e)); }

if (isProd) add(env.ALLOWED_ORIGINS ? "ok" : "todo", "Website", env.ALLOWED_ORIGINS ? "Allowed origins are set." : "ALLOWED_ORIGINS is empty. Fine if you only have the mobile app.");

const MARK = { ok: "[ok]     ", todo: "[to do]  ", bad: "[problem]" };
console.log(`\nChecking as ${isProd ? "production" : "development"}\n`);
for (const [k, name, says] of rows) console.log(`${MARK[k]} ${name}\n           ${says}\n`);
const left = rows.filter(([k]) => k !== "ok").length;
console.log(left ? `${left} left to do.` : "Everything is ready.");
if (db) await closeDb();
process.exit(rows.some(([k]) => k === "bad") ? 1 : 0);
