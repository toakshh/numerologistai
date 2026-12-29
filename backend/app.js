import cors from "cors";
import express from "express";
import helmet from "helmet";
import { visitor } from "./address.js";
import { config, isProd } from "./config.js";
import { Stop } from "./conversation.js";
import adminRoutes from "./routes/admin.js";
import appRoutes from "./routes/app.js";
import { screen } from "./input.js";
import { pictureData } from "./notices.js";
import { gate, ipOf, limit, strike } from "./shield.js";

const PALM_PATH = /^\/api\/people\/[\da-f-]{36}\/palm$/;

export function createApp() {
  const app = express();
  app.set("trust proxy", config.trustProxy ?? 1); // one step is enough to know it was https
  // Works out the visitor on any host. Setting TRUST_PROXY goes back to counting proxies by hand.
  if (config.trustProxy === null) app.use((req, _res, next) => { Object.defineProperty(req, "ip", { value: visitor(req.socket.remoteAddress, req.headers["x-forwarded-for"]), configurable: true }); next(); });
  app.disable("x-powered-by");
  app.use(helmet({
    contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], scriptSrc: ["'self'"], styleSrc: ["'self'"], fontSrc: ["'self'"], imgSrc: ["'self'", "data:"], connectSrc: ["'self'"], formAction: ["'self'"], frameAncestors: ["'none'"], baseUri: ["'none'"] } },
    crossOriginResourcePolicy: { policy: "cross-origin" },
    hsts: isProd ? { maxAge: 63072000, includeSubDomains: true } : false,
  }));
  app.get("/health", (_req, res) => res.json({ ok: true }));
  // Before the shield, so the app can read why it was refused.
  app.use("/api", cors({ origin: (o, cb) => cb(null, !o || config.origins.includes(o)), methods: ["GET", "POST", "PATCH", "DELETE"], allowedHeaders: ["Authorization", "Content-Type", "X-Device", "X-Device-Info"], maxAge: 86400 }));
  app.use(gate);
  app.use(limit(60_000, 400)); // everything, before any body is read
  // Palm photos are the one large thing anyone can send. That route reads its own body, after sign-in.
  const small = express.json({ limit: "32kb" });
  app.use((req, res, next) => (PALM_PATH.test(req.path) || req.path === "/admin/api/pictures" ? next() : small(req, res, next)));
  app.use(screen);
  // Pictures sent with notifications. Phones and Google fetch them, so they are public, with names nobody can guess.
  app.get("/media/:file", async (req, res, next) => {
    const id = /^([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})\.jpg$/.exec(req.params.file)?.[1], data = id && (await pictureData(id));
    if (!data) return next();
    res.set({ "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=31536000, immutable", "Content-Disposition": "inline; filename=picture.jpg", "Content-Security-Policy": "default-src 'none'; sandbox" }).send(data);
  });
  app.use(adminRoutes);
  app.use(appRoutes);
  app.use((req, res) => {
    if (!/^\/(favicon.ico|robots.txt)?$/.test(req.path)) strike(ipOf(req), "probe", { path: req.originalUrl });
    res.status(404).json({ error: "Not found", code: "missing" });
  });
  app.use((err, req, res, _next) => {
    if (res.headersSent) return res.end();
    if (err instanceof Stop) return res.status(err.status).json({ error: err.message, code: err.code, ...err.extra });
    if (String(err.type).startsWith("entity.") || err.type === "encoding.unsupported") strike(ipOf(req), err.type === "entity.too.large" ? "big" : "body", { path: req.path });
    if (err.type === "entity.parse.failed" || err.type === "entity.too.large") return res.status(400).json({ error: "That request couldn't be read.", code: "invalid" });
    console.error(err);
    res.status(500).json({ error: "Something went wrong on our side. Try again.", code: "server" });
  });
  return app;
}
