import { z } from "zod";
import { Stop } from "../conversation.js";
import { deviceOf } from "../devices.js";
import { bearer, ipOf, strike } from "../shield.js";
import { userByToken } from "../users.js";

/** Validates a body and answers in plain words when something is off. */
export function parse(schema, body) {
  const r = schema.safeParse(body ?? {});
  if (r.success) return r.data;
  const issue = r.error.issues[0];
  throw new Stop(422, "invalid", issue.message, { field: issue.path.join(".") });
}

export async function requireUser(req, _res, next) {
  const token = bearer(req);
  const user = await userByToken(token);
  if (!user) {
    if (req.get("authorization")) strike(ipOf(req), "token", { path: req.path });
    throw new Stop(401, "signin", "Please sign in again.");
  }
  if (user.suspended) throw new Stop(403, "suspended", "This account has been paused. Write to support if you think that's a mistake.");
  req.user = Object.assign(user, { ip: ipOf(req), device: deviceOf(req) });
  req.token = token;
  next();
}

/** Server-sent events over a POST, with heartbeats so proxies keep it open. */
export async function stream(res, run) {
  const emit = (event, data) => {
    if (res.writableEnded || res.destroyed) return;
    if (!res.headersSent) {
      res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no", Connection: "keep-alive" });
      res.flushHeaders();
    }
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  const beat = setInterval(() => { if (res.headersSent && !res.writableEnded) res.write(": \n\n"); }, 15_000);
  try {
    await run(emit);
    res.end();
  } catch (err) {
    if (!res.headersSent) throw err;
    const known = err instanceof Stop;
    if (!known) console.error("stream", err);
    emit("error", { error: known ? err.message : "Something went wrong. Try again.", code: known ? err.code : "server", ...(known ? err.extra : {}) });
    res.end();
  } finally { clearInterval(beat); }
}

export const email = z.string("Enter your email.").trim().toLowerCase().max(200).pipe(z.email("That email doesn't look right."));
export const password = z.string("Enter a password.").min(10, "Use at least 10 characters.").max(200, "That password is too long.");
export const tz = z.string().max(60).regex(/^[\w+\-/]+$/).optional().catch(undefined);
