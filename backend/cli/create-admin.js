// Creates an administrator, or resets one that exists:
//   npm run admin:create
// It writes to whichever database the environment points at. For a host without
// a shell, run it on your computer with the production MONGODB_URI and DATA_KEY.

import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import QRCode from "qrcode";
import { config } from "../config.js";
import { closeDb, collection, connect } from "../db.js";
import { hashPassword, id, newTotpSecret, seal } from "../crypto.js";
import { normalizeEmail } from "../users.js";

let hidden = false;
const output = new Writable({ write(chunk, _enc, done) { if (!hidden) process.stdout.write(chunk); done(); } });
const rl = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY });
const lines = rl[Symbol.asyncIterator]();
async function ask(question, secret = false) {
  process.stdout.write(question);
  hidden = secret;
  const { value = "" } = await lines.next();
  hidden = false;
  if (secret) process.stdout.write("\n");
  return value;
}
const stop = async (message) => { console.error(message); rl.close(); await closeDb(); process.exit(1); };

await connect();
console.log(`Database: ${config.mongoUri ? "MongoDB" : "local development file"}`);
const email = normalizeEmail(await ask("Admin email: "));
if (!/^\S+@\S+\.\S+$/.test(email)) await stop("That isn't an email address.");
const password = await ask("Password, 14 characters or more (hidden): ", true);
if (password.length < 14) await stop("Too short. Use at least 14 characters.");
rl.close();

const old = await collection("admins").findOne({ email });
const adminId = old?.id ?? id();
const secret = newTotpSecret();
await collection("admins").updateOne({ id: adminId }, { $set: { id: adminId, email, passwordHash: await hashPassword(password), totp: seal(secret, adminId), fails: 0, lockedUntil: 0, lastStep: 0, createdAt: old?.createdAt ?? Date.now() } }, { upsert: true });
await collection("adminSessions").deleteMany({ adminId });

const uri = `otpauth://totp/${encodeURIComponent(`Numerologist AI:${email}`)}?secret=${secret}&issuer=${encodeURIComponent("Numerologist AI")}`;
console.log(`\n${old ? "Reset" : "Created"} ${email}.\nScan this with Google Authenticator, 1Password or similar:\n`);
console.log(await QRCode.toString(uri, { type: "terminal", small: true }));
console.log(`Or type this key: ${secret}\n\nThen sign in at /admin`);
await closeDb();
