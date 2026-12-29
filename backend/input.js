// Every request body passes here before any route sees it.
//
// Nothing typed is ever run: the database gets values, never commands, and the
// app and the console print text as text. This is a second wall. It turns away
// bodies built to confuse or overload the server, and reports people who paste
// code into boxes meant for words, so they show up under Security.

import { isCode } from "./brain/guard.js";
import { ipOf, strike } from "./shield.js";

const SECRET = new Set(["password", "idToken", "token"]); // checked by their own rules, and never logged
const MAX_DEPTH = 4, MAX_VALUES = 80;

/** "ok", "shape" (too deep, too many parts, odd names) or "code". */
export function inspect(body, most = MAX_VALUES) {
  let values = 0, code = false;
  const walk = (v, depth, key) => {
    if (depth > MAX_DEPTH || ++values > most) return false;
    if (typeof v === "string") { if (!SECRET.has(key) && isCode(v)) code = true; return true; }
    if (!v || typeof v !== "object") return true;
    // Names such as $gt or __proto__ are only ever sent by someone trying something.
    return Object.entries(v).every(([k, x]) => (Array.isArray(v) || /^[a-zA-Z][a-zA-Z0-9]{0,40}$/.test(k)) && k !== "constructor" && walk(x, depth + 1, k));
  };
  return walk(body, 0, "") ? (code ? "code" : "ok") : "shape";
}

export function screen(req, res, next) {
  if (!req.body || typeof req.body !== "object") return next();
  // The console can choose hundreds of people for one notification.
  const found = inspect(req.body, req.path.startsWith("/admin/api/notices") ? 1200 : MAX_VALUES);
  if (found === "ok") return next();
  strike(ipOf(req), found === "code" ? "code" : "body", { path: req.path });
  // In the chat, Anka answers it herself: someone in danger may have pasted something odd along with it.
  if (found === "code" && req.path === "/api/chat") return next();
  res.status(found === "code" ? 422 : 400).json({ error: found === "code" ? "Please use plain words here, without code." : "That request couldn't be read.", code: "invalid" });
}
