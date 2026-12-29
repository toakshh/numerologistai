import sharp from "sharp";
import { createApp } from "./app.js";
import { assertReady, config, isProd } from "./config.js";
import { closeDb, collection, connect } from "./db.js";
import { tidyNotices } from "./notices.js";
import { startSender } from "./sender.js";
import { getSettings } from "./settings.js";
import { harden, loadBlocks } from "./shield.js";
import { eraseUser } from "./users.js";

// A second lock: here the image library can open JPEGs and nothing else, whatever is sent to it.
sharp.block({ operation: ["VipsForeignLoad"] });
sharp.unblock({ operation: ["VipsForeignLoadJpegBuffer"] });

assertReady();
await connect().catch((err) => { console.error("Database unavailable:", err.message); process.exit(1); });

const server = createApp().listen(config.port, async () => {
  console.log(`Numerologist AI backend on http://localhost:${config.port}  (admin at /admin)`);
  console.log(`Storage: ${config.mongoUri ? "MongoDB" : "local file, development only"}. AI: ${config.aiStub ? "stand-in" : (await getSettings()).chatModel}.`);
});

harden(server);
await loadBlocks(true).catch(() => {});

/** Housekeeping: expired sessions and old counters. Closed accounts are kept unless the console says otherwise. */
async function tidy() {
  const now = Date.now();
  await collection("sessions").deleteMany({ expiresAt: { $lt: now } });
  await collection("adminSessions").deleteMany({ createdAt: { $lt: now - 864e5 } });
  await collection("usage").deleteMany({ at: { $lt: now - 3 * 864e5 } });
  await collection("events").deleteMany({ at: { $lt: now - 90 * 864e5 } });
  await collection("verifications").deleteMany({ expiresAt: { $lt: now - 36e5 } });
  await collection("results").deleteMany({ expiresAt: { $lt: now } });
  await collection("activity").deleteMany({ at: { $lt: now - 30 * 864e5 } });
  await collection("attacks").deleteMany({ at: { $lt: now - 30 * 864e5 } });
  await collection("blocks").deleteMany({ until: { $lt: now - 30 * 864e5 } });
  await tidyNotices(now);
  const { eraseClosedAfterDays: days } = await getSettings();
  if (days) for (const u of await collection("users").find({ deletedAt: { $gt: 0, $lt: now - days * 864e5 } }, { limit: 200 })) await eraseUser(u.id);
}
const run = () => tidy().catch((e) => console.error("tidy", e.message));
run();
setInterval(run, 6 * 36e5).unref();
startSender();
if (config.selfUrl) setInterval(() => fetch(`${config.selfUrl}/health`).catch(() => {}), 14 * 60_000).unref();

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close(async () => { await closeDb(); process.exit(0); });
    setTimeout(() => process.exit(0), isProd ? 25_000 : 500).unref();
  });
}
