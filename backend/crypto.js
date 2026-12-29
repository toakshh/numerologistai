// Passwords, tokens, one-time codes and encryption at rest. Node crypto only.

import crypto from "node:crypto";
import { promisify } from "node:util";
import { config } from "./config.js";

const scrypt = promisify(crypto.scrypt);
const COST = { N: 32768, r: 8, p: 3 }; // OWASP-recommended scrypt profile, 32 MB per hash
const MAXMEM = 128 * 1024 * 1024;

export const id = () => crypto.randomUUID();
export const newToken = () => crypto.randomBytes(32).toString("base64url");
export const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password.normalize("NFKC"), salt, 64, { ...COST, maxmem: MAXMEM });
  return `scrypt$${COST.N}$${COST.r}$${COST.p}$${salt.toString("hex")}$${hash.toString("hex")}`;
}

let decoy;
/** Always does the same work, so response time never reveals whether an account exists. */
export async function verifyPassword(password, stored) {
  decoy ??= await hashPassword(newToken());
  const [, N, r, p, salt, hash] = (stored || decoy).split("$");
  const want = Buffer.from(hash, "hex");
  const got = await scrypt(String(password).normalize("NFKC"), Buffer.from(salt, "hex"), want.length, { N: +N, r: +r, p: +p, maxmem: MAXMEM });
  return crypto.timingSafeEqual(got, want) && Boolean(stored);
}

/** AES-256-GCM. `aad` ties the ciphertext to its owner so records cannot be swapped. */
export function seal(value, aad) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", config.dataKey, iv);
  c.setAAD(Buffer.from(aad));
  const body = Buffer.concat([c.update(JSON.stringify(value), "utf8"), c.final()]);
  return `v1.${Buffer.concat([iv, c.getAuthTag(), body]).toString("base64")}`;
}

export function open(sealed, aad) {
  const raw = Buffer.from(sealed.slice(3), "base64");
  const d = crypto.createDecipheriv("aes-256-gcm", config.dataKey, raw.subarray(0, 12));
  d.setAAD(Buffer.from(aad));
  d.setAuthTag(raw.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8"));
}

// --- one-time codes (RFC 6238, SHA-1, 6 digits, 30 seconds) ---

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function newTotpSecret() {
  return [...crypto.randomBytes(20)].reduce((bits, b) => bits + b.toString(2).padStart(8, "0"), "")
    .match(/.{5}/g).map((b) => B32[parseInt(b, 2)]).join("");
}
export function totp(secret, step) {
  const bits = [...secret].map((c) => B32.indexOf(c).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac("sha1", key).update(counter).digest();
  const o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
}
/** Returns the matching time step (to block reuse), or null. */
export function verifyTotp(secret, code, lastStep = 0, now = Date.now()) {
  if (!/^\d{6}$/.test(String(code))) return null;
  const step = Math.floor(now / 30000);
  for (const s of [step, step - 1, step + 1]) {
    if (s > lastStep && crypto.timingSafeEqual(Buffer.from(totp(secret, s)), Buffer.from(code))) return s;
  }
  return null;
}

/** Six digits for an emailed code. */
export const newCode = () => String(crypto.randomInt(1e6)).padStart(6, "0");
/** Codes are short, so their hash is keyed: a stolen database can't be searched for them. */
export const codeHash = (code, about) => crypto.createHmac("sha256", config.dataKey ?? "").update(`code:${about}:${code}`).digest("hex");
