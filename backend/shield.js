// The outer wall: rate limits, attack detection, automatic blocking, and a
// record of both for the admin console.
//
// What it can't do: absorb a flood of traffic large enough to fill the server's
// network connection. That needs a service in front, such as Cloudflare.

import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { isTest } from "./config.js";
import { collection } from "./db.js";
import { getSettings, metric } from "./settings.js";
import { userByToken, userKey } from "./users.js";

const MINUTE = 60_000;
/** One key per address. IPv6 is grouped by /64, since one machine can hold a whole block. */
export const ipOf = (req) => ipKeyGenerator(req.ip ?? "unknown", 64);
export const bearer = (req) => /^Bearer ([\w-]{32,100})$/.exec(req.get("authorization") || "")?.[1] ?? "";

// --- blocks: kept in the database, mirrored in memory for speed ---

let blocks = new Map();
let loadedAt = 0;
export async function loadBlocks(force = false) {
  if (!force && Date.now() - loadedAt < 15_000) return;
  loadedAt = Date.now();
  const rows = await collection("blocks").find({ until: { $gt: Date.now() } }).catch(() => null);
  if (rows) blocks = new Map(rows.map((b) => [b.id, b]));
}
export const isBlocked = (id) => (blocks.get(id)?.until ?? 0) > Date.now();
export async function block(ip, ms, { reason, by, auto = false }) {
  const b = { id: ip, until: Date.now() + ms, reason, by, auto, at: Date.now() };
  blocks.set(ip, b);
  await collection("blocks").updateOne({ id: ip }, { $set: b, $inc: { times: 1 } }, { upsert: true });
}
export async function unblock(ip) {
  blocks.delete(ip);
  scores.delete(ip);
  await collection("blocks").deleteMany({ id: ip });
}

// --- attack attempts: counted per address, kind and minute, so a flood writes little ---

/** Points towards an automatic block. Mobile networks share addresses, so one mistake never blocks. */
const WEIGHT = { flood: 1, login: 2, recover: 3, token: 1, scan: 8, probe: 4, body: 1, big: 3, csrf: 8, admin: 4, injection: 2, code: 4, file: 8, blocked: 0 };
const TRIP = 40, FORGET = 10 * MINUTE;
const scores = new Map();
const pending = new Map();

export function strike(ip, type, { path = "", who = null } = {}) {
  if (!ip) return;
  const minute = Math.floor(Date.now() / MINUTE);
  const id = `${ip}|${type}|${minute}`;
  const p = pending.get(id) ?? { ip, type, at: minute * MINUTE, path: path.slice(0, 120), who, n: 0 };
  p.n++;
  if (pending.size < 5000 || pending.has(id)) pending.set(id, p);
  if (!WEIGHT[type]) return;
  const now = Date.now();
  const s = scores.get(ip);
  const points = (s && now - s.at < FORGET ? s.points : 0) + WEIGHT[type];
  if (scores.size > 20_000) scores.clear();
  scores.set(ip, { points, at: now });
  if (points >= TRIP && !blocks.has(ip)) {
    scores.delete(ip);
    autoBlock(ip, type).catch((e) => console.error("block", e.message));
  }
}
async function autoBlock(ip, type) {
  const before = await collection("blocks").findOne({ id: ip });
  const ms = Math.min(15 * MINUTE * 4 ** Math.min(before?.times ?? 0, 4), 24 * 60 * MINUTE); // 15 min, 1 h, 4 h, 16 h, 24 h
  await block(ip, ms, { reason: type, by: "automatic", auto: true });
  await metric({ blocks: 1 });
  console.warn(`Blocked ${ip} for ${Math.round(ms / MINUTE)} minutes (${type})`);
}
export async function flushAttacks() {
  const rows = [...pending.entries()];
  pending.clear();
  const total = rows.reduce((t, [, p]) => t + (p.type === "blocked" ? 0 : p.n), 0);
  if (total) await metric({ attacks: total });
  await Promise.all(rows.map(([id, { n, ...p }]) => collection("attacks").updateOne({ id }, { $set: p, $inc: { n } }, { upsert: true }).catch(() => {})));
}
if (!isTest) setInterval(() => flushAttacks().catch(() => {}), 5000).unref();

// --- middleware ---

const SCAN = /(^|\/)(\.env|\.git|\.aws|\.ssh|wp-|wordpress|phpmyadmin|cgi-bin|vendor|actuator|solr|boaform|config\.(json|php|yml)|xmlrpc|server-status|HNAP1|owa|autodiscover)|\.(php\d?|aspx?|jsp|cgi|sql|bak|ini|sh)($|\?|\/)|(\.\.|%2e%2e)(\/|%2f|\\)|<script|%3cscript|union(\s|%20|\+)+select|\$\{jndi:/i;

/** First in line. Refuses blocked addresses and notices scanners. */
export async function gate(req, res, next) {
  await loadBlocks();
  const ip = ipOf(req);
  const b = blocks.get(ip);
  if (b && b.until > Date.now()) {
    // Someone signed in may share an address with an attacker. They still have their own limits.
    const innocent = b.auto && !req.path.startsWith("/admin") && bearer(req) && (await userByToken(bearer(req)));
    if (!innocent) {
      strike(ip, "blocked", { path: req.path });
      return res.status(403).json({ error: "Too many unusual requests from your network. Try again later.", code: "blocked" });
    }
  }
  if (SCAN.test(req.originalUrl)) {
    strike(ip, "scan", { path: req.originalUrl });
    return res.status(404).json({ error: "Not found", code: "missing" });
  }
  next();
}

const limiting = () => !isTest || process.env.TEST_LIMITS === "1";

/**
 * A rate limit. Keyed by address, or by account with `by: "user"`, so people
 * sharing a mobile network don't use up each other's allowance.
 */
export const limit = (windowMs, max, { by = "ip", message = "Too many requests. Wait a minute and try again." } = {}) =>
  rateLimit({
    windowMs,
    limit: async () => ((await getSettings()).shieldUp ? Math.max(1, Math.floor(max / 4)) : max),
    standardHeaders: "draft-7", legacyHeaders: false,
    skip: () => !limiting(),
    keyGenerator: (req) => (by === "user" && req.user ? `u:${req.user.id}` : ipOf(req)),
    handler: (req, res) => {
      strike(ipOf(req), "flood", { path: req.path, who: req.user ? userKey(req.user.id) : null });
      res.status(429).json({ error: message, code: "slow" });
    },
  });

/** A cap on something for the whole service, whoever is asking. */
export const limitAll = (windowMs, max, message) =>
  rateLimit({ windowMs, limit: max, standardHeaders: false, legacyHeaders: false, skip: () => !limiting(), keyGenerator: () => "everyone", handler: (_req, res) => res.status(503).json({ error: message, code: "busy" }) });

/** Limits how many replies are being written at once, across everyone. */
export function slots(max) {
  let used = 0;
  return {
    async run(fn, onFull) {
      if (used >= max) return onFull();
      used++;
      try { return await fn(); } finally { used--; }
    },
  };
}

/** Closes connections that send their request suspiciously slowly, or hoard sockets. */
export function harden(server) {
  server.headersTimeout = 15_000;
  server.requestTimeout = 30_000;
  server.keepAliveTimeout = 65_000;
  server.maxRequestsPerSocket = 1000;
  server.maxConnections = 2000;
}

export const _reset = () => { blocks.clear(); scores.clear(); pending.clear(); loadedAt = 0; };
