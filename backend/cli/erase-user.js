// Permanently erases one account and everything it owns. For legal erasure
// requests, since deleting in the app only closes the account.
//   npm run user:erase -- someone@example.com
//   npm run user:erase -- <user id>
import { createInterface } from "node:readline/promises";
import { closeDb, collection, connect } from "../db.js";
import { eraseUser, normalizeEmail } from "../users.js";

const who = process.argv[2];
if (!who) { console.error("Say which account: an email address or a user ID."); process.exit(1); }
await connect();
const email = normalizeEmail(who);
const found = who.includes("@") ? [...(await collection("users").find({ email })), ...(await collection("users").find({ closedEmail: email }))] : await collection("users").find({ id: who });
if (!found.length) { console.error("No such account."); await closeDb(); process.exit(1); }
for (const u of found) console.log(`${u.id}  ${u.email ?? u.closedEmail ?? "guest"}  ${u.deletedAt ? `closed ${new Date(u.deletedAt).toISOString().slice(0, 10)}` : "open"}  ${await collection("messages").count({ userId: u.id })} messages`);
const rl = createInterface({ input: process.stdin, output: process.stdout });
const sure = await rl.question(`\nThis can't be undone. Type ERASE to remove ${found.length === 1 ? "it" : `all ${found.length}`}: `);
rl.close();
if (sure.trim() === "ERASE") { for (const u of found) await eraseUser(u.id); console.log("Erased."); } else console.log("Nothing was changed.");
await closeDb();
