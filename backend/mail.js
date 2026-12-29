// Sends sign-in codes through any SMTP service (see .env.example). Without one,
// development prints the code in the server's terminal instead.

import nodemailer from "nodemailer";
import { config, isProd, isTest } from "./config.js";
import { translator } from "./i18n.js";

let transport;
export const canMail = () => Boolean(config.smtp) || !isProd;
export const outbox = []; // tests read this

const escape = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const KINDS = {
  verify: ["Your Numerologist AI code is {code}", "Enter this code in the app to confirm your email:"],
  reset: ["Your Numerologist AI password code is {code}", "Enter this code in the app to choose a new password:"],
  exists: ["You already have a Numerologist AI account", "Someone, probably you, tried to create an account with this email. You already have one, so sign in instead. If you've forgotten your password, choose \"Forgot password\" in the app."],
};
export async function sendMail(to, kind, code, lang) {
  const t = translator(lang), [subjectLine, body] = KINDS[kind];
  const subject = t(subjectLine, { code }), lead = t(body), foot = kind === "exists" ? t("If this wasn't you, you can ignore this email.") : t("It works for 15 minutes. If you didn't ask for it, you can ignore this email.");
  if (isTest) { outbox.push({ to, kind, code, subject }); return; }
  if (!config.smtp) { console.log(`\n[mail not configured] To: ${to}\n${subject}\n`); return; }
  transport ??= nodemailer.createTransport(config.smtp);
  await transport.sendMail({
    from: config.mailFrom, to, subject, text: `${lead}\n\n${code ? `${code}\n\n` : ""}${foot}`,
    html: `<div style="font:16px/1.5 system-ui,sans-serif;color:#12231c;max-width:440px;margin:auto;padding:24px"><p>${escape(lead)}</p>${code ? `<p style="font-size:34px;font-weight:700;letter-spacing:6px;color:#b01c5b;margin:20px 0">${code}</p>` : ""}<p style="color:#4b5e55;font-size:14px">${escape(foot)}</p></div>`,
  });
}

/** For `npm run setup:check`: signs in to the email service, and sends one real message if given an address. */
export async function checkMail(to) {
  const t = nodemailer.createTransport(config.smtp);
  await t.verify();
  if (to) await t.sendMail({ from: config.mailFrom, to, subject: "Numerologist AI can send email", text: "This is a test from your server. Sign-up codes will arrive like this one." });
  t.close?.();
}
