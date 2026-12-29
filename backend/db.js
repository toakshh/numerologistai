// Storage. MongoDB when MONGODB_URI is set (always in production). Otherwise a
// small local store with the same calls, so development and tests need no server.

import fs from "node:fs";
import path from "node:path";
import { config, DATA_DIR, isTest } from "./config.js";

const INDEXES = {
  users: [[{ id: 1 }, { unique: true }], [{ email: 1 }, { unique: true, partialFilterExpression: { email: { $type: "string" } } }], [{ googleId: 1 }, { unique: true, partialFilterExpression: { googleId: { $type: "string" } } }], [{ guest: 1, lastSeenAt: 1 }]],
  verifications: [[{ id: 1 }, { unique: true }], [{ expiresAt: 1 }]],
  sessions: [[{ id: 1 }, { unique: true }], [{ userId: 1 }], [{ expiresAt: 1 }]],
  people: [[{ id: 1 }, { unique: true }], [{ userId: 1 }]],
  messages: [[{ id: 1 }, { unique: true }], [{ userId: 1, personId: 1, at: -1 }], [{ userId: 1, clientId: 1 }]],
  memories: [[{ id: 1 }, { unique: true }], [{ userId: 1, personId: 1 }]],
  palmPhotos: [[{ id: 1 }, { unique: true }], [{ userId: 1, personId: 1 }]],
  readings: [[{ id: 1 }, { unique: true }], [{ userId: 1, personId: 1, at: -1 }]],
  usage: [[{ id: 1 }, { unique: true }], [{ at: 1 }]],
  reports: [[{ id: 1 }, { unique: true }], [{ status: 1, at: -1 }], [{ userId: 1 }]],
  feedback: [[{ id: 1 }, { unique: true }], [{ at: -1 }], [{ userId: 1 }], [{ about: 1 }]],
  events: [[{ at: -1 }]],
  topics: [[{ id: 1 }, { unique: true }]],
  settings: [[{ id: 1 }, { unique: true }]],
  admins: [[{ id: 1 }, { unique: true }], [{ email: 1 }, { unique: true }]],
  adminSessions: [[{ id: 1 }, { unique: true }], [{ adminId: 1 }]],
  audit: [[{ at: -1 }]],
  metrics: [[{ id: 1 }, { unique: true }]],
  results: [[{ id: 1 }, { unique: true }], [{ userId: 1 }], [{ expiresAt: 1 }]],
  activity: [[{ at: -1 }], [{ userId: 1, at: -1 }], [{ type: 1, at: -1 }]],
  attacks: [[{ id: 1 }, { unique: true }], [{ at: -1 }], [{ ip: 1 }]],
  blocks: [[{ id: 1 }, { unique: true }], [{ until: 1 }]],
  providers: [[{ id: 1 }, { unique: true }]],
  links: [[{ id: 1 }, { unique: true }], [{ userId: 1 }], [{ kind: 1, value: 1 }], [{ lastAt: -1 }]],
  notices: [[{ id: 1 }, { unique: true }], [{ status: 1, nextAt: 1 }], [{ createdAt: -1 }]],
  noticeRuns: [[{ id: 1 }, { unique: true }], [{ status: 1, nextAt: 1 }], [{ noticeId: 1, createdAt: -1 }]],
  inbox: [[{ id: 1 }, { unique: true }], [{ userId: 1, at: -1 }], [{ at: 1 }]],
  pushTokens: [[{ id: 1 }, { unique: true }], [{ userId: 1 }]],
  pictures: [[{ id: 1 }, { unique: true }], [{ at: 1 }]],
};

let backend;

export function collection(name) {
  if (!(name in INDEXES)) throw new Error(`Unknown collection ${name}`);
  backend ??= config.mongoUri && !isTest ? mongo() : local();
  return backend.collection(name);
}

export async function connect() {
  collection("users");
  await backend.ready?.();
}
export const closeDb = () => backend?.close?.();

// --- MongoDB ---

function mongo() {
  let client;
  const ready = (async () => {
    const { MongoClient } = await import("mongodb");
    client = new MongoClient(config.mongoUri, { maxPoolSize: 10, serverSelectionTimeoutMS: 8000 });
    await client.connect();
    const db = client.db(config.mongoDb);
    await Promise.all(Object.entries(INDEXES).flatMap(([name, list]) => list.map(([k, o]) => db.collection(name).createIndex(k, o ?? {}))));
    return db;
  })();
  ready.catch(() => {}); // surfaced by whoever awaits it
  const c = async (name) => (await ready).collection(name);
  const NO_ID = { projection: { _id: 0 } };
  return {
    ready: () => ready,
    close: () => client?.close(),
    collection: (name) => ({
      findOne: async (q) => (await c(name)).findOne(q, NO_ID),
      find: async (q = {}, { sort, limit, skip } = {}) => {
        let cur = (await c(name)).find(q, NO_ID);
        if (sort) cur = cur.sort(sort);
        if (skip) cur = cur.skip(skip);
        if (limit) cur = cur.limit(limit);
        return cur.toArray();
      },
      insertOne: async (d) => { await (await c(name)).insertOne({ ...d }); },
      updateOne: async (q, u, o = {}) => { const r = await (await c(name)).updateOne(q, u, o); return { matched: r.matchedCount + (r.upsertedCount || 0) }; },
      updateMany: async (q, u) => { await (await c(name)).updateMany(q, u); },
      /** Update and return the new document. */
      bump: async (q, u) => (await c(name)).findOneAndUpdate(q, u, { upsert: true, returnDocument: "after", ...NO_ID }),
      deleteMany: async (q) => (await (await c(name)).deleteMany(q)).deletedCount,
      /** Adds many at once, leaving any that already exist alone. Returns the ones that were new. */
      insertNew: async (docs) => {
        if (!docs.length) return [];
        try { await (await c(name)).insertMany(docs.map((d) => ({ ...d })), { ordered: false }); return docs; } catch (e) {
          const failed = [e.writeErrors ?? []].flat();
          if (!failed.length || failed.some((w) => w.code !== 11000)) throw e;
          const old = new Set(failed.map((w) => w.index));
          return docs.filter((_, i) => !old.has(i));
        }
      },
      /** Every different value of one field. */
      distinct: async (field, q = {}) => (await c(name)).distinct(field, q),
      count: async (q = {}) => (await c(name)).countDocuments(q),
    }),
  };
}

// --- local store: the subset of query and update operators used in this codebase ---

const OPS = {
  $gt: (a, b) => a > b, $gte: (a, b) => a >= b, $lt: (a, b) => a < b, $lte: (a, b) => a <= b,
  $ne: (a, b) => a !== b, $in: (a, b) => b.includes(a ?? null), // as MongoDB does, null also finds a missing field
};
const get = (o, p) => p.split(".").reduce((x, k) => x?.[k], o);
function put(o, p, v) {
  const keys = p.split(".");
  const last = keys.pop();
  const target = keys.reduce((x, k) => (x[k] ??= {}), o);
  if (v === undefined) delete target[last]; else target[last] = v;
}
function matches(doc, q) {
  return Object.entries(q).every(([k, v]) => {
    const have = get(doc, k);
    if (v && typeof v === "object" && !Array.isArray(v)) {
      return Object.entries(v).every(([op, x]) => {
        if (!OPS[op]) throw new Error(`Local store does not support ${op}`);
        return OPS[op](have, x);
      });
    }
    return (have ?? null) === (v ?? null);
  });
}
function apply(doc, u) {
  for (const [k, v] of Object.entries(u.$set ?? {})) put(doc, k, structuredClone(v));
  for (const [k, v] of Object.entries(u.$inc ?? {})) put(doc, k, (get(doc, k) ?? 0) + v);
  for (const k of Object.keys(u.$unset ?? {})) put(doc, k, undefined);
}

function local() {
  const file = path.join(DATA_DIR, "dev.json");
  let data = {};
  let stamp = 0;
  let timer = null;
  /** Pick up changes made by another process, such as `npm run admin:create`. */
  const sync = () => {
    if (isTest || timer || !fs.existsSync(file)) return;
    const m = fs.statSync(file).mtimeMs;
    if (m !== stamp) { data = JSON.parse(fs.readFileSync(file, "utf8")); stamp = m; }
  };
  const flush = () => {
    clearTimeout(timer);
    timer = null;
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data), { mode: 0o600 });
    stamp = fs.statSync(file).mtimeMs;
  };
  const save = () => { if (!isTest) timer ??= setTimeout(flush, 200); };
  const copy = (d) => (d ? structuredClone(d) : null);
  return {
    close: () => { if (timer) flush(); },
    collection(name) {
      const rows = () => { sync(); return (data[name] ??= []); };
      const unique = INDEXES[name].filter(([, o]) => o?.unique).map(([k]) => Object.keys(k)[0]);
      const create = (q, u) => {
        const doc = structuredClone(Object.fromEntries(Object.entries(q).filter(([, v]) => typeof v !== "object")));
        apply(doc, u);
        rows().push(doc);
        return doc;
      };
      return {
        findOne: async (q) => copy(rows().find((d) => matches(d, q))),
        async find(q = {}, { sort, limit, skip = 0 } = {}) {
          let out = rows().filter((d) => matches(d, q));
          if (sort) {
            const keys = Object.entries(sort);
            out = [...out].sort((a, b) => { for (const [k, dir] of keys) { const [x, y] = [get(a, k), get(b, k)]; if (x !== y) return (x > y ? 1 : -1) * dir; } return 0; });
          }
          return out.slice(skip, limit ? skip + limit : undefined).map(copy);
        },
        async insertOne(d) {
          const all = rows();
          for (const k of unique) if (d[k] != null && all.some((r) => r[k] === d[k])) throw Object.assign(new Error("duplicate key"), { code: 11000 });
          all.push(copy(d));
          save();
        },
        async updateOne(q, u, { upsert } = {}) {
          const doc = rows().find((d) => matches(d, q));
          if (doc) apply(doc, u); else if (upsert) create(q, u);
          save();
          return { matched: doc || upsert ? 1 : 0 };
        },
        async updateMany(q, u) { for (const d of rows()) if (matches(d, q)) apply(d, u); save(); },
        async bump(q, u) {
          let doc = rows().find((d) => matches(d, q));
          if (doc) apply(doc, u); else doc = create(q, u);
          save();
          return copy(doc);
        },
        async deleteMany(q) {
          const all = rows();
          const keep = all.filter((d) => !matches(d, q));
          data[name] = keep;
          save();
          return all.length - keep.length;
        },
        async insertNew(docs) {
          const all = rows(), have = new Set(all.map((r) => r.id)), fresh = docs.filter((d) => !have.has(d.id));
          all.push(...fresh.map(copy));
          save();
          return fresh;
        },
        distinct: async (field, q = {}) => [...new Set(rows().filter((d) => matches(d, q)).map((d) => get(d, field)).filter((v) => v !== undefined))],
        count: async (q = {}) => rows().filter((d) => matches(d, q)).length,
      };
    },
  };
}
