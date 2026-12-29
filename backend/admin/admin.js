// The admin console. Plain DOM, no dependencies, no inline script or style.
// Text from the server is only ever set as text, never as HTML.

import { noticePages } from "./notices.js";

const root = document.getElementById("app");
const el = (tag, props = {}, ...kids) => {
  const svg = ["svg", "g", "rect", "line", "text", "title"].includes(tag);
  const n = svg ? document.createElementNS("http://www.w3.org/2000/svg", tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false || v === null) continue;
    if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (["value", "checked", "disabled"].includes(k) && !svg) n[k] = v;
    else n.setAttribute(k === "cls" ? "class" : k, v === true ? "" : v);
  }
  n.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false).map((x) => (x instanceof Node ? x : document.createTextNode(String(x)))));
  return n;
};
const fmt = new Intl.NumberFormat("en");
const when = (t) => (t ? new Date(t).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "Never");
let timer;
const toast = (t) => { const box = document.getElementById("toast"); box.replaceChildren(el("p", {}, t)); clearTimeout(timer); timer = setTimeout(() => box.replaceChildren(), 3500); };

async function api(path, method = "GET", body) {
  const res = await fetch(`/admin/api${path}`, { method, credentials: "same-origin", headers: { "X-Requested-With": "nai-admin", ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data;
  if (res.status === 401 && path !== "/login") signIn();
  throw new Error(data.error || "Something went wrong.");
}
/** Runs an action from a button, and reports either way. */
const act = (fn, done) => async (e) => {
  e?.preventDefault();
  const b = e?.submitter ?? e?.currentTarget;
  if (b) b.disabled = true;
  try { await fn(e); if (done) toast(done); } catch (err) { toast(err.message); } finally { if (b) b.disabled = false; }
};

function signIn() {
  const error = el("p", { cls: "error", role: "alert" });
  const form = el("form", { onsubmit: async (e) => {
    e.preventDefault(); error.textContent = "";
    const f = Object.fromEntries(new FormData(form)); const b = form.querySelector("button"); b.disabled = true;
    try { const { email } = await api("/login", "POST", f); shell(email); } catch (err) { error.textContent = err.message; form.code.value = ""; form.code.focus(); }
    b.disabled = false;
  } },
    el("div", {}, el("h1", {}, "Numerologist AI admin"), el("p", { cls: "muted" }, "Password and authenticator code.")),
    el("label", {}, "Email", el("input", { name: "email", type: "email", autocomplete: "username", maxlength: 200, required: true, autofocus: true })),
    el("label", {}, "Password", el("input", { name: "password", type: "password", autocomplete: "current-password", maxlength: 200, required: true })),
    el("label", {}, "6-digit code", el("input", { name: "code", inputmode: "numeric", autocomplete: "one-time-code", pattern: "[0-9]{6}", maxlength: 6, required: true })),
    error, el("button", { cls: "btn", type: "submit" }, "Sign in"));
  root.replaceChildren(el("div", { cls: "login" }, form));
}

const PAGES = { Overview: overview, Activity: activity, Security: security, People: people, Feedback: feedback, Reports: reports, Notifications: () => notices.list(), Readings: readings, AI: ai, Settings: settings, Safety: safety, "Admin log": log };
const LIVE = { Activity: 6000, Security: 10_000, Notifications: 8000 }; // these refresh themselves while open
let main, beat;
function shell(email) {
  main = el("main");
  const nav = el("nav", { "aria-label": "Admin" }, el("strong", {}, "Numerologist AI"),
    Object.keys(PAGES).map((p) => el("button", { type: "button", "data-page": p, onclick: () => go(p) }, p)),
    el("div", { cls: "who muted" }, email, el("br"), el("button", { type: "button", cls: "btn quiet", onclick: act(async () => { await api("/logout", "POST"); signIn(); }) }, "Sign out")));
  root.replaceChildren(el("div", { cls: "shell" }, nav, main));
  go("Overview");
}
async function go(page) {
  clearInterval(beat);
  document.querySelectorAll("nav [data-page]").forEach((b) => b.toggleAttribute("aria-current", b.dataset.page === page));
  main.replaceChildren(el("h1", {}, page), el("p", { cls: "muted" }, "Loading"));
  try { const kids = await PAGES[page](); main.replaceChildren(el("h1", {}, page), ...kids); } catch (e) { main.replaceChildren(el("h1", {}, page), el("p", { cls: "error" }, e.message)); return; }
  if (LIVE[page]) beat = setInterval(async () => {
    // Leave the page alone while someone is typing or choosing in it.
    if (document.visibilityState !== "visible" || main.contains(document.activeElement) && document.activeElement.matches("input, select")) return;
    try { const kids = await PAGES[page](); if (beat) main.replaceChildren(el("h1", {}, page), ...kids); } catch { /* next time */ }
  }, LIVE[page]);
}
/** Shows something other than a tab, and stops the tab refreshing underneath. */
const show = (...kids) => { clearInterval(beat); beat = null; main.replaceChildren(...kids.flat().filter(Boolean)); scrollTo(0, 0); };
const nowrap = (t) => el("span", { cls: "nowrap" }, t);
const ago = (t) => { const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : when(t); };

// --- activity ---

const filter = { type: "", user: "", before: 0 };
async function activity() {
  const q = new URLSearchParams(Object.entries(filter).filter(([, v]) => v)).toString();
  const { entries, now, hour } = await api(`/activity?${q}`);
  const kinds = ["message", "reading", "joined", "registered", "signed in", "signed out", "added a person", "removed a person", "reset password", "exported data", "gave feedback", "sent a report", "help", "cleared a chat", "reported a sign-in problem", "closed account"];
  const DID = { message: "Sent a message", reading: "Opened a reading", joined: "Started as a guest", registered: "Created an account", "signed in": "Signed in", "signed out": "Signed out", "added a person": "Added a person", "removed a person": "Removed a person", "reset password": "Reset their password", "exported data": "Exported their data", "sent a report": "Reported a reply", help: "Was shown crisis help", "gave feedback": "Gave feedback", "cleared a chat": "Cleared a chat", "reported a sign-in problem": "Reported a sign-in problem", "closed account": "Deleted their account" };
  const again = (patch) => { Object.assign(filter, { before: 0 }, patch); go("Activity"); };
  return [
    stats([["Here now", now], ["Actions this hour", fmt.format(hour)]]),
    el("p", { cls: "muted" }, "What people did and when, for the last 30 days. To read a conversation, open the person. Each time is written to the admin log."),
    el("div", { cls: "row" }, el("select", { "aria-label": "Kind of activity", cls: "slim", onchange: (e) => { e.target.blur(); again({ type: e.target.value }); } }, el("option", { value: "" }, "Everything"), kinds.map((k) => el("option", { value: k, selected: filter.type === k }, DID[k]))), filter.user && el("button", { cls: "btn quiet", type: "button", onclick: () => again({ user: "" }) }, "Show everyone"), filter.before > 0 && el("button", { cls: "btn quiet", type: "button", onclick: () => again({}) }, "Back to latest")),
    table(["Who", "Did", "When", "From"], entries.map((e) => [e.userId ? el("button", { cls: "link", type: "button", onclick: () => again({ user: e.userId }) }, e.email ?? `Guest ${e.userId.slice(0, 8)}`) : "Someone", [DID[e.type] ?? e.type, e.detail && el("span", { cls: "muted" }, `, ${e.detail}`)], nowrap(ago(e.at)), e.ip ?? ""]), "Nothing yet."),
    entries.length === 60 && el("div", {}, el("button", { cls: "btn quiet", type: "button", onclick: () => { filter.before = entries.at(-1).at; go("Activity"); } }, "Earlier")),
  ].filter(Boolean);
}

// --- security ---

const ATTACK = { flood: "Too many requests", login: "Wrong password", recover: "Wrong recovery code", token: "Invalid session", scan: "Scanning for weaknesses", probe: "Unknown address", body: "Malformed request", big: "Oversized request", csrf: "Forged admin request", admin: "Admin sign-in failed", code: "Code typed into the app", file: "Disguised or unsafe file", injection: "Tried to change Anka's rules", "by hand": "Blocked by hand" };
async function security() {
  const s = await api("/security");
  const doBlock = (ip, hours) => act(async () => { await api("/security/block", "POST", { ip, hours }); document.activeElement?.blur(); go("Security"); }, `Blocked ${ip}`);
  const total = Object.values(s.kinds).reduce((a, b) => a + b, 0);
  const blocked = new Set(s.blocks.map((b) => b.ip));
  const ip = el("input", { name: "ip", "aria-label": "Address to block", placeholder: "Address, such as 203.0.113.9", maxlength: 60, required: true });
  const hours = el("select", { "aria-label": "For how long", cls: "slim" }, [[1, "1 hour"], [24, "1 day"], [168, "1 week"], [8760, "1 year"]].map(([v, l]) => el("option", { value: v }, l)));
  return [
    el("section", { cls: `banner ${s.shieldUp ? "up" : ""}` }, el("div", {}, el("h2", {}, s.shieldUp ? "Shield is up" : total ? "Watching" : "All quiet"), el("p", {}, s.shieldUp ? "New profiles are closed and every limit is a quarter of normal. People already using the app can carry on." : "Raise the shield during an attack. It closes new profiles and cuts every limit to a quarter.")), el("button", { cls: s.shieldUp ? "btn" : "btn quiet", type: "button", onclick: act(async () => { await api("/settings", "PATCH", { shieldUp: !s.shieldUp }); document.activeElement?.blur(); go("Security"); }) }, s.shieldUp ? "Lower the shield" : "Raise the shield")),
    stats([["Attempts, last 24 hours", fmt.format(total)], ["Blocked right now", fmt.format(s.blocks.length)], ...Object.entries(s.kinds).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => [ATTACK[k] ?? k, fmt.format(n)])]),
    chart("Attack attempts, last 14 days", s.days, "attacks"),
    el("h2", {}, "Where it's coming from"),
    table(["Address", "Attempts", "What", "Last tried", "Last seen", ""], s.sources.map((x) => [x.ip, x.turnedAway ? `${fmt.format(x.total)}, plus ${fmt.format(x.turnedAway)} turned away` : fmt.format(x.total), Object.entries(x.types).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${ATTACK[k] ?? k} (${n})`).join(", "), el("code", {}, x.path || "-"), nowrap(ago(x.last)), blocked.has(x.ip) ? el("span", { cls: "tag bad" }, "Blocked") : el("button", { cls: "btn quiet small", type: "button", onclick: doBlock(x.ip, 24) }, "Block for a day")]), "Nothing suspicious in the last 7 days."),
    el("h2", {}, "Phones with more than one account"),
    table(["Phone", "Accounts", "Last used", ""], s.devices.map((d) => [phone(d), el("div", {}, d.accounts.slice(0, 10).map((u) => el("div", {}, el("button", { cls: "link", type: "button", onclick: act(() => person(u.id)) }, nameOf(u)), " ", status(u)))), nowrap(ago(d.lastAt)), blocked.has(`device:${d.value}`) ? el("span", { cls: "tag bad" }, "Blocked") : el("button", { cls: "btn quiet small", type: "button", onclick: doBlock(`device:${d.value}`, 8760) }, "Block phone")]), "None in the last 30 days."),
    el("h2", {}, "Blocked addresses and phones"),
    table(["Address", "Why", "By", "Until", ""], s.blocks.map((b) => [b.ip.startsWith("device:") ? `Phone (${b.ip.slice(7, 13)})` : b.ip, ATTACK[b.reason] ?? b.reason, b.by, when(b.until), el("button", { cls: "btn quiet small", type: "button", onclick: act(async () => { await api("/security/unblock", "POST", { ip: b.ip }); document.activeElement?.blur(); go("Security"); }, "Unblocked") }, "Unblock")]), "Nobody is blocked."),
    el("form", { cls: "row", onsubmit: (e) => { e.preventDefault(); doBlock(ip.value.trim(), Number(hours.value))(e); } }, ip, hours, el("button", { cls: "btn quiet", type: "submit" }, "Block")),
    el("h2", {}, "Admins signed in"),
    table(["Who", "From", "Device", "Active", ""], s.sessions.map((x) => [x.email ?? "", x.ip ?? "", (x.agent ?? "").replace(/^.*\((.*?)\).*$/, "$1").slice(0, 48), nowrap(ago(x.usedAt)), x.current ? el("span", { cls: "tag good" }, "You") : el("button", { cls: "btn quiet small", type: "button", onclick: act(async () => { await api(`/security/sessions/${x.key}/end`, "POST"); go("Security"); }, "Signed out") }, "Sign out")]), ""),
    el("p", { cls: "muted" }, "Repeat offenders are blocked automatically: 15 minutes the first time, up to a day. A flood big enough to fill the server's connection has to be stopped before it arrives, so put Cloudflare or similar in front of this server."),
  ];
}

const stats = (pairs) => el("dl", { cls: "stats" }, pairs.map(([k, v]) => el("div", {}, el("dt", {}, k), el("dd", {}, v))));
const table = (heads, rows, empty) => (rows.length ? el("div", { cls: "table" }, el("table", {}, el("thead", {}, el("tr", {}, heads.map((h) => el("th", { scope: "col" }, h)))), el("tbody", {}, rows.map((r) => el("tr", {}, r.map((c) => el("td", {}, c))))))) : el("p", { cls: "muted" }, empty));

async function overview() {
  const { totals, days, settings, silent } = await api("/overview");
  const t = days.at(-1), sum = (k) => days.reduce((a, d) => a + d[k], 0), usd = days.reduce((a, d) => a + d.cost.usd, 0);
  const badge = document.querySelector('nav [data-page="Reports"]');
  badge.replaceChildren("Reports", ...(totals.openReports ? [el("span", { cls: "count" }, totals.openReports)] : []));
  const safetyTotal = (k) => days.reduce((a, d) => a + (d.safety[k] ?? 0), 0);
  return [
    settings.chatEnabled ? null : el("p", { cls: "error" }, "Anka is paused. Turn her back on in Settings."),
    silent ? el("section", { cls: "banner" }, el("div", {}, el("h2", { cls: "error" }, "Anka can't answer anyone right now"), el("p", {}, silent)), el("button", { cls: "btn", type: "button", onclick: () => go("AI") }, "Fix it under AI")) : null,
    el("h2", {}, "Today"),
    stats([["Messages answered", fmt.format(t.chats)], ["Readings", fmt.format(t.readings)], ["New guests", fmt.format(t.guests)], ["New members", fmt.format(t.members)], ["Failed replies", fmt.format(t.errors)], ["AI cost, estimated", `$${t.cost.usd.toFixed(2)}${t.cost.partial ? "+" : ""}`]]),
    chart("Messages answered, last 30 days", days, "chats"),
    el("h2", {}, "Last 30 days"),
    stats([["Members", fmt.format(totals.members)], ["Guests", fmt.format(totals.guests)], ["Active this week", fmt.format(totals.active)], ["Deleted accounts", fmt.format(totals.closed)], ["Felt right / off", `${sum("liked")} / ${sum("disliked")}`], ["AI cost, estimated", `$${usd.toFixed(2)}`], ["Numbers corrected", fmt.format(sum("numbersCorrected"))], ["Results reused", fmt.format(sum("reused"))], ["Tokens saved", fmt.format(sum("tokensSaved"))], ["Crisis replies", fmt.format(safetyTotal("crisis"))], ["Refused", fmt.format(safetyTotal("refused") + safetyTotal("output"))]]),
  ].filter(Boolean);
}
function chart(title, days, key) {
  const max = Math.max(...days.map((d) => d[key]), 4), W = 900, H = 150, w = W / days.length;
  const out = el("output", {}, "Point at a day for its total.");
  const say = (d) => { out.textContent = `${d.day}: ${fmt.format(d[key])}`; };
  return el("div", { cls: "chart" }, el("h2", {}, title), out,
    el("svg", { viewBox: `0 0 ${W} ${H + 20}`, preserveAspectRatio: "none", role: "img", "aria-label": `${title}. Highest day ${max}.` },
      el("line", { x1: 0, x2: W, y1: H, y2: H }),
      days.map((d, i) => { const h = d[key] ? Math.max((d[key] / max) * (H - 8), 3) : 0; return el("g", { tabindex: 0, onmouseenter: () => say(d), onfocus: () => say(d) }, el("rect", { cls: "hit", x: i * w, y: 0, width: w, height: H }), el("rect", { cls: "bar", x: i * w + 3, y: H - h, width: w - 6, height: h, rx: 3 }), el("title", {}, `${d.day}: ${d[key]}`)); })),
    el("div", { cls: "row muted" }, el("span", {}, days[0].day), " to ", el("span", {}, days.at(-1).day)));
}

const LISTS = [["all", "Everyone"], ["members", "Members"], ["guests", "Guests"], ["paused", "Paused"], ["deleted", "Deleted accounts"]];
const status = (u) => (u.deletedAt ? el("span", { cls: "tag bad" }, "Deleted") : u.mergedInto ? el("span", { cls: "tag" }, "Joined into a member") : u.suspended ? el("span", { cls: "tag bad" }, "Paused") : u.guest ? el("span", { cls: "tag" }, "Guest") : el("span", { cls: "tag good" }, "Member"));
const nameOf = (u) => u.email ?? `Guest ${u.id.slice(0, 8)}`;
const phone = (d) => (d ? `${d.label || "Phone"} (${d.value.slice(0, 6)})` : "");
async function people(q = "", page = 0, list = "all") {
  const { users, more } = await api(`/users?q=${encodeURIComponent(q)}&page=${page}&list=${list}`);
  const box = el("input", { type: "search", value: q, placeholder: "Full email or user ID", maxlength: 200, "aria-label": "Find a person" });
  const load = async (nq, np, nl = list) => { const kids = await people(nq, np, nl); main.replaceChildren(el("h1", {}, "People"), ...kids); };
  const gone = list === "deleted";
  return [
    el("form", { cls: "row", onsubmit: act(() => load(box.value, 0)) }, el("select", { cls: "slim", "aria-label": "Which accounts", onchange: act((e) => load(q, 0, e.target.value)) }, LISTS.map(([v, l]) => el("option", { value: v, selected: v === list }, l))), box, el("button", { cls: "btn quiet", type: "submit" }, "Find")),
    gone && el("p", { cls: "muted" }, "People who deleted their account. They can't sign in. Their data is kept until it is erased on the server."),
    table(["Person", "Joined", gone ? "Deleted" : "Last here", "Phone", "Status"], users.map((u) => [el("button", { cls: "link", type: "button", onclick: act(() => person(u.id)) }, nameOf(u)), nowrap(when(u.createdAt)), nowrap(when(gone ? u.deletedAt : u.lastSeenAt)), u.device ? [phone(u.device), u.device.others > 0 && el("span", { cls: "tag bad" }, ` +${u.device.others} more`)].filter(Boolean) : "", status(u)]), gone ? "Nobody has deleted their account." : "Nobody found. Search needs the exact email or ID."),
    el("div", { cls: "row" }, page > 0 && el("button", { cls: "btn quiet", type: "button", onclick: act(() => load(q, page - 1)) }, "Newer"), more && el("button", { cls: "btn quiet", type: "button", onclick: act(() => load(q, page + 1)) }, "Older")),
  ].filter(Boolean);
}
function palmView(p) {
  if (!p) return el("p", { cls: "muted" }, "Removed by them.");
  const DETAIL = { takenAt: "Taken", make: "Made by", model: "Camera", software: "Software", lens: "Lens", lat: "Latitude", lon: "Longitude", altitude: "Altitude, m", iso: "ISO", exposure: "Exposure, s", aperture: "Aperture", focal: "Focal length, mm", width: "Width", height: "Height" };
  return el("div", {}, el("p", {}, `Added ${when(p.at)} from ${p.device || "an unknown device"}`), el("div", { cls: "two" }, ["left", "right"].map((side) => el("figure", {}, el("img", { src: `data:image/jpeg;base64,${p.photos[side].image}`, alt: `${side} palm`, cls: "palm" }),
    table([side === "left" ? "Left palm" : "Right palm", ""], [...Object.entries(p.photos[side].details).map(([k, v]) => [DETAIL[k] ?? k, k === "takenAt" ? String(v).replace("T", " ") : String(v)]), ...Object.entries(p.seen?.hands?.[side] ?? {}).filter(([, v]) => v !== "unsure").map(([k, v]) => [`Seen: ${k}`, v])], "No details")))));
}
async function person(id) {
  clearInterval(beat);
  const [{ user: u, counts: c, today, links }, { conversations: talks }] = await Promise.all([api(`/users/${id}`), api(`/users/${id}/conversations`)]);
  const go2 = (action, done) => act(async () => { await api(`/users/${id}/${action}`, "POST"); await person(id); }, done);
  const button = (label, action, done, cls = "quiet") => el("button", { cls: `btn ${cls}`, type: "button", onclick: go2(action, done) }, label);
  const close = el("button", { cls: "btn danger", type: "button", onclick: (e) => { if (e.currentTarget.dataset.sure) return go2("close", "Account closed")(e); e.currentTarget.dataset.sure = "1"; e.currentTarget.textContent = "Close this account? Press again"; } }, "Close account");
  const others = (l) => (l.others.length ? el("div", {}, l.others.slice(0, 12).map((o) => el("div", {}, el("button", { cls: "link", type: "button", onclick: act(() => person(o.id)) }, nameOf(o)), " ", status(o)))) : "Nobody else");
  const block = (l) => el("button", { cls: "btn quiet small", type: "button", onclick: act(async () => { await api("/security/block", "POST", { ip: l.kind === "device" ? `device:${l.value}` : l.value, hours: 8760 }); }, "Blocked") }, "Block");
  const part = (kind) => links.filter((l) => l.kind === kind);
  main.replaceChildren(...[el("div", { cls: "row" }, el("button", { cls: "btn quiet", type: "button", onclick: () => go("People") }, "Back")), el("div", { cls: "row" }, el("h1", {}, nameOf(u)), status(u)), el("p", { cls: "muted" }, u.id, u.deletedAt ? `. Deleted ${when(u.deletedAt)}` : ""),
    stats([["Messages", c.messages], ["Readings", c.readings], ["People added", c.people], ["Notes kept", c.memories], ["Reports sent", c.reports], ["Used today", `${today.chat} / ${today.reading}`]]),
    talks.length ? el("h2", {}, "Conversations") : null,
    talks.length ? el("p", { cls: "muted" }, "Private to this person. Open one only when you need to. Your name goes in the admin log each time.") : null,
    talks.length ? table(["About", "Messages", "Deleted by them", "Last message", ""], talks.map((k) => [[k.name, k.isSelf ? el("span", { cls: "muted" }, ", themselves") : k.relation && el("span", { cls: "muted" }, `, ${k.relation}`), k.removedAt && el("span", { cls: "tag bad" }, "Removed")].filter(Boolean), k.messages, k.deleted ? el("span", { cls: "tag bad" }, k.deleted === k.messages ? "All" : k.deleted) : "None", nowrap(ago(k.lastAt)), el("button", { cls: "btn quiet small", type: "button", onclick: act(() => talk(id, k)) }, "Open")])) : el("p", { cls: "muted" }, "No conversations yet."),
    u.mergedInto && el("p", {}, "This guest signed in to an account. ", el("button", { cls: "btn quiet small", type: "button", onclick: act(() => person(u.mergedInto)) }, "Open it")),
    el("div", { cls: "row" }, el("button", { cls: "btn quiet", type: "button", onclick: () => { Object.assign(filter, { type: "", user: id, before: 0 }); go("Activity"); } }, "See activity"), !u.deletedAt && !u.mergedInto && el("button", { cls: "btn quiet", type: "button", onclick: act(() => notices.write({ people: [u] })) }, "Send a notification"), ...(u.deletedAt ? [button("Reopen account", "reopen", "Reopened", "")] : u.mergedInto ? [] : [u.suspended ? button("Restore access", "restore", "Restored", "") : button("Pause account", "suspend", "Paused and signed out"), button("Sign out everywhere", "signout", "Signed out everywhere"), button("Reset today's limits", "reset-limits", "Limits reset"), close])),
    c.palms ? el("h2", {}, "Palm photos") : null,
    c.palms ? el("p", { cls: "muted" }, "Fingerprints and skin ridges are removed before anything is kept. Opening these goes in the admin log.") : null,
    c.palms ? el("div", {}, el("button", { cls: "btn quiet", type: "button", onclick: act(async (e) => { const { palm } = await api(`/users/${id}/palm`); e.target.closest("div").replaceWith(palmView(palm)); }) }, "Open palm photos")) : null,
    el("h2", {}, "Phones"),
    table(["Phone", "First used", "Last used", "Also used by", ""], part("device").map((l) => [phone(l), nowrap(when(l.firstAt)), nowrap(ago(l.lastAt)), others(l), block(l)]), "No phone recorded. Browsers and older versions don't always send one."),
    el("h2", {}, "Networks"),
    el("p", { cls: "muted" }, "A shared network is weak evidence. Homes, offices and mobile carriers put many people behind one address."),
    table(["Address", "First used", "Last used", "Also used by", ""], part("network").map((l) => [l.value, nowrap(when(l.firstAt)), nowrap(ago(l.lastAt)), others(l), block(l)]), "None recorded."),
  ].filter(Boolean));
}

async function talk(id, k, before) {
  const { messages, more } = await api(`/users/${id}/conversations/${k.personId}${before ? `?before=${before}` : ""}`);
  main.replaceChildren(...[el("div", { cls: "row" }, el("button", { cls: "btn quiet", type: "button", onclick: act(() => person(id)) }, "Back")), el("h1", {}, `Conversation about ${k.name}`),
    more && el("div", {}, el("button", { cls: "btn quiet", type: "button", onclick: act(() => talk(id, k, messages[0].at)) }, "Earlier")),
    el("div", { cls: "talk" }, messages.map((x) => el("article", { cls: `line ${x.role}${x.deletedAt ? " gone" : ""}` }, el("header", {}, el("b", {}, x.role === "user" ? "Them" : "Anka"), el("span", { cls: "muted" }, when(x.at)), x.deletedAt && el("span", { cls: "tag bad" }, `Deleted ${when(x.deletedAt)}`), x.help && el("span", { cls: "tag bad" }, "Crisis help shown"), x.feedback > 0 && el("span", { cls: "tag good" }, "Felt right"), x.feedback < 0 && el("span", { cls: "tag bad" }, "Felt off")), el("p", {}, x.text)))),
  ].filter(Boolean));
}

// --- feedback ---

const WHY = { true: "It felt true", timing: "The timing was clear", kind: "The way she said it", useful: "They can use it", "not-me": "Doesn't sound like them", vague: "Too vague", "wrong-number": "A number or date is wrong", "too-long": "Too long", tone: "The way she said it", language: "The language is off", "sign-in": "Can't sign in", other: "Something else" };
const picks = { value: "", status: "new", before: 0 };
async function feedback() {
  const q = new URLSearchParams(Object.entries(picks).filter(([, v]) => v)).toString();
  const d = await api(`/feedback?${q}`);
  const again = (p) => { Object.assign(picks, { before: 0 }, p); go("Feedback"); };
  const drop = (label, key, options) => el("select", { cls: "slim", "aria-label": label, onchange: (e) => again({ [key]: e.target.value }) }, options.map(([v, l]) => el("option", { value: v, selected: picks[key] === v }, l)));
  const share = (title, tally, name = (k) => k) => { const rows = Object.entries(tally).sort((a, b) => b[1].liked + b[1].wrong - a[1].liked - a[1].wrong).slice(0, 10); return rows.length ? el("div", {}, el("h2", {}, title), table(["", "Liked", "Went wrong"], rows.map(([k, v]) => [name(k), v.liked || "", v.wrong || ""]))) : null; };
  const total = d.totals.liked + d.totals.wrong;
  return [
    stats([["Liked, 30 days", d.totals.liked], ["Went wrong, 30 days", d.totals.wrong], ["Liked share", total ? `${Math.round((d.totals.liked / total) * 100)}%` : "-"]]),
    el("div", { cls: "tallies" }, share("Reasons", d.reasons, (k) => WHY[k] ?? k), share("By model", d.models), share("By language", d.languages)),
    el("div", { cls: "row" }, drop("What kind", "value", [["", "Liked and went wrong"], ["wrong", "What went wrong"], ["liked", "What people liked"]]), drop("Status", "status", [["new", "New"], ["done", "Handled"], ["", "All"]]), picks.before > 0 && el("button", { cls: "btn quiet", type: "button", onclick: () => again({}) }, "Back to latest")),
    ...(d.feedback.length ? d.feedback.map((f) => el("article", { cls: "report" },
      el("div", { cls: "row" }, el("span", { cls: `tag ${f.value > 0 ? "good" : "bad"}` }, f.value > 0 ? "Liked" : "Went wrong"), el("h2", {}, f.kind === "reading" ? `Reading: ${f.title}` : f.kind === "app" ? "About the app" : f.kind === "sign-in" ? "Trouble signing in" : "A reply"), el("span", { cls: "muted" }, when(f.at))),
      f.reasons.length && f.kind !== "sign-in" ? el("div", { cls: "row" }, f.reasons.map((x) => el("span", { cls: "tag" }, WHY[x] ?? x))) : null,
      f.note && el("p", { cls: "note" }, f.note), f.question && el("p", {}, el("span", { cls: "muted" }, "They asked: "), f.question), f.text && el("blockquote", {}, f.text),
      f.contact && el("p", {}, el("span", { cls: "muted" }, "Reply to: "), f.contact),
      el("div", { cls: "row" }, f.status === "new" && el("button", { cls: "btn", type: "button", onclick: act(async () => { await api(`/feedback/${f.id}/done`, "POST"); go("Feedback"); }, "Handled") }, "Mark as handled"), f.userId && el("button", { cls: "btn quiet", type: "button", onclick: act(() => person(f.userId)) }, "Open person"), el("span", { cls: "muted" }, [f.model, f.lang, f.device].filter(Boolean).join(", "))))) : [el("p", { cls: "muted" }, "Nothing here yet.")]),
    d.more && el("div", {}, el("button", { cls: "btn quiet", type: "button", onclick: () => { picks.before = d.feedback.at(-1).at; go("Feedback"); } }, "Earlier")),
  ].filter(Boolean);
}

// --- AI ---

const modelLists = {};
const JOBS = { chatModel: "Chat", readingModel: "Written readings", notesModel: "Memory", backupModel: "Backup", palmModel: "Palm photos", palmCheckModel: "Palm photos, second look" };
let justSaved = "";
async function ai() {
  const { providers, roles } = await api("/ai");
  const ready = (p) => (p.key ? p.check?.ok !== false : p.keyless);
  const lacks = (p) => (ready(p) ? "" : p.key ? ", key not working" : ", no key yet");
  const byId = Object.fromEntries(providers.map((p) => [p.id, p]));
  const pick = (role, title, hint) => {
    const cut = roles[role].indexOf("/"), now = { provider: roles[role].slice(0, cut), model: roles[role].slice(cut + 1) };
    const out = el("p", { cls: "muted", role: "status" });
    const service = el("select", { "aria-label": `${title}: provider` }, providers.map((p) => el("option", { value: p.id, selected: p.id === now.provider }, `${p.name}${lacks(p)}`)));
    const model = el("select", { "aria-label": `${title}: model` });
    const typed = el("input", { "aria-label": `${title}: model name`, placeholder: "Exact model name", maxlength: 120, autocomplete: "off", spellcheck: "false" });
    const OTHER = "\u0000other";
    const show = () => { typed.hidden = model.value !== OTHER; };
    const value = () => `${service.value}/${(model.value === OTHER ? typed.value : model.value).trim()}`;
    const fill = async (chosen) => {
      const id = service.value, p = byId[id];
      const draw = (list, suggested, note) => {
        if (service.value !== id) return; // they moved on while it was loading
        const best = [...new Set([suggested[role], ...Object.values(suggested)].filter(Boolean))], rest = list.filter((m) => !best.includes(m)), want = chosen || suggested[role] || list[0];
        const option = (m) => el("option", { value: m, selected: m === want }, m === suggested[role] ? `${m} (suggested)` : m);
        model.replaceChildren(...[want && !best.includes(want) && !rest.includes(want) && option(want), best.length && el("optgroup", { label: "Suggested" }, best.map(option)), rest.length && el("optgroup", { label: "Everything this key can use" }, rest.map(option)), el("option", { value: OTHER, selected: !want }, "Type a model name")].filter(Boolean));
        out.textContent = note; show();
      };
      // The suggestions show at once. The provider's own list joins them when it arrives.
      draw([], p.suggested, p.key || p.keyless ? "Loading the full list" : "Add a key below to use this provider.");
      if (!p.key && !p.keyless) return;
      try { const d = (modelLists[id] ??= await api(`/ai/providers/${id}/models`)); if (d.problem) delete modelLists[id]; draw(d.models, d.suggested, d.problem); } catch (e) { draw([], p.suggested, e.message); }
    };
    service.addEventListener("change", () => fill("")); model.addEventListener("change", show);
    fill(now.model);
    const tryIt = el("button", { cls: "btn quiet", type: "button", onclick: async (e) => {
      const b = e.currentTarget; b.disabled = true; out.textContent = "Asking it to work out a name";
      try { const t = await api("/ai/try", "POST", { model: value() }); out.textContent = `Answered in ${(t.ms / 1000).toFixed(1)} s. ${t.calculates ? "It used the calculator, so readings will be exact." : "It didn't use the calculator. It can chat, but it can't work out other people's numbers or dates, so choose another model for chat and readings."} It said: "${t.text}"`; } catch (err) { out.textContent = err.message; }
      b.disabled = false;
    } }, "Try it");
    const save = el("button", { cls: "btn", type: "button", onclick: act(async () => { await api("/settings", "PATCH", { [role]: value() }); roles[role] = value(); }, `${title} saved`) }, "Save");
    return el("section", { cls: "role" }, el("div", {}, el("h2", {}, title), el("p", { cls: "muted" }, hint)), el("div", { cls: "role-pick" }, service, model, typed), el("div", { cls: "row" }, save, tryIt), out);
  };
  const service = (p) => {
    const key = el("input", { type: "password", autocomplete: "off", maxlength: 500, placeholder: p.key ? `Saved, ends in ${p.key.last4}` : p.keyless ? "Not needed for most local servers" : "Paste the API key" });
    const url = p.ownUrl && el("input", { type: "url", maxlength: 300, value: p.url, placeholder: "https://api.example.com/v1" });
    const form = el("form", { cls: "form", onsubmit: act(async () => {
      const body = { ...(key.value ? { key: key.value } : {}), ...(url && url.value && url.value !== p.url ? { url: url.value } : {}) };
      if (!Object.keys(body).length) throw new Error("Nothing to save.");
      const b = form.querySelector("[type=submit]"); b.textContent = "Checking the key";
      const { check: c, filled } = await api(`/ai/providers/${p.id}`, "PUT", body); delete modelLists[p.id]; justSaved = p.id; await go("AI");
      toast(c.ok ? (Object.keys(filled).length ? `${p.name} works, and is now doing: ${Object.keys(filled).map((r) => JOBS[r].toLowerCase()).join(", ")}` : `${p.name} works`) : `Saved, but it doesn't work yet. ${c.says}`);
    }) },
      el("label", {}, "API key", key, el("small", {}, p.key?.from === "environment" ? `Using ${p.env} from the server. A key saved here takes its place.` : "Encrypted when saved, and never shown again.", p.page && [" ", el("a", { href: p.page, target: "_blank", rel: "noopener noreferrer" }, "Get a key")])),
      url && el("label", {}, "Address", url, el("small", {}, "Anything that speaks the OpenAI chat format. It usually ends in /v1. If you change it, type the key again: a saved key is never sent to a new address.")),
      el("div", { cls: "row" }, el("button", { cls: "btn", type: "submit" }, "Save"), p.key?.from === "saved" && el("button", { cls: "btn quiet", type: "button", onclick: act(async () => { await api(`/ai/providers/${p.id}/forget`, "POST"); delete modelLists[p.id]; go("AI"); }, "Key removed") }, "Remove key"),
        p.key && el("button", { cls: "btn quiet", type: "button", onclick: act(async () => { const { check: c } = await api(`/ai/providers/${p.id}/check`, "POST"); delete modelLists[p.id]; justSaved = p.id; await go("AI"); toast(c.ok ? "The key works" : c.says); }) }, "Check the key")));
    const jobs = Object.entries(p.suggested), whole = jobs.every(([r, m]) => r === "backupModel" || roles[r] === `${p.id}/${m}`);
    const put = (as, label, cls) => el("button", { cls: `btn ${cls}`, type: "button", onclick: act(async () => { const r = await api(`/ai/providers/${p.id}/use`, "POST", { as }); justSaved = p.id; await go("AI"); toast(r.note || (as === "all" ? `Anka now uses ${p.name}` : `${p.name} is the backup`)); }) }, label);
    const works = p.key && p.check?.ok !== false;
    const starter = jobs.length > 0 && el("div", { cls: "starter" }, el("h3", {}, "Suggested models"), el("dl", {}, jobs.map(([r, m]) => el("div", {}, el("dt", {}, JOBS[r]), el("dd", {}, m)))),
      works ? el("div", { cls: "row" }, whole ? el("span", { cls: "tag good" }, "In use") : put("all", `Use ${p.name} for everything`, ""), roles.backupModel.startsWith(`${p.id}/`) ? el("span", { cls: "tag good" }, "Is the backup") : put("backup", "Use only as the backup", "quiet")) : el("p", { cls: "muted" }, p.key ? "You can use these once the key works." : "Add a key to use these."));
    const tag = !p.key ? (p.keyless ? el("span", { cls: "tag" }, "No key needed") : el("span", { cls: "tag" }, "No key")) : p.check ? el("span", { cls: `tag ${p.check.ok ? "good" : "bad"}` }, p.check.ok ? "Working" : "Key not working") : el("span", { cls: "tag" }, "Key not checked yet");
    return el("details", { open: justSaved === p.id }, el("summary", {}, p.name, " ", tag), p.check && !p.check.ok && el("p", { cls: "error pad-x", role: "alert" }, p.check.says), form, starter);
  };
  return [
    pick("chatModel", "Chat", "Anka's voice in conversation. Choose the best writer you can afford."),
    pick("readingModel", "Written readings", "Long pieces. Often the same as chat."),
    pick("notesModel", "Memory", "Keeps Anka's notes after each reply. A small, cheap model is enough."),
    pick("palmModel", "Palm photos", "Must be able to see images. It only notes what is visible, and is never told the person's numbers."),
    pick("palmCheckModel", "Palm photos, second look", "Choose a different model that can see images. Only what both report is kept."),
    pick("backupModel", "Backup", "Steps in when the first choice is down or out of credit. Pick a different provider to be safest."),
    el("h2", {}, "Providers"), el("p", { cls: "muted" }, "Add a key and it is checked straight away, with good models already picked. You can change any of them above. Messages are sent to whichever provider you choose, so keep the Privacy Policy in step with it."),
    ...providers.map(service),
  ];
}

/* --- form pieces --- */
const input = (label, name, value, hint, props = {}) => el("label", {}, label, el(props.rows ? "textarea" : "input", { name, value, ...props }), hint && el("small", {}, hint));
const select = (label, name, value, options, hint) => el("label", {}, label, el("select", { name }, options.map(([v, l]) => el("option", { value: v, selected: v === value }, l))), hint && el("small", {}, hint));
const check = (label, name, on) => el("label", { cls: "check" }, el("input", { type: "checkbox", name, checked: on }), label);

async function readings() {
  const { topics } = await api("/topics");
  const editor = (t, fresh) => {
    const form = el("form", { cls: "form", onsubmit: act(async () => { const f = new FormData(form); await api(`/topics/${fresh ? f.get("id") : t.id}`, "PUT", { title: f.get("title"), line: f.get("line"), guidance: f.get("guidance"), access: f.get("access"), order: Number(f.get("order")), enabled: f.has("enabled") }); go("Readings"); }, "Saved") },
      fresh && input("ID", "id", "", "Lowercase letters, numbers and hyphens. Can't be changed later.", { pattern: "[a-z0-9-]{2,40}", required: true }),
      input("Title", "title", t.title, null, { required: true, maxlength: 60 }), input("Line under the title", "line", t.line, null, { required: true, maxlength: 120 }),
      input("What Anka should cover", "guidance", t.guidance, "Never shown to users. Her manner and safety rules apply whatever you write here.", { rows: 5, required: true, maxlength: 2000 }),
      el("div", { cls: "two" }, select("Who can open it", "access", t.access, [["everyone", "Everyone"], ["members", "People with an account"], ["soon", "Nobody yet (shown as not open)"]]), input("Position", "order", t.order, null, { type: "number", min: 0, max: 999, required: true })),
      check("Show in the app", "enabled", t.enabled), el("div", {}, el("button", { cls: "btn", type: "submit" }, "Save")));
    return el("details", {}, el("summary", {}, fresh ? "Add a reading" : t.title, " ", !fresh && !t.enabled && el("span", { cls: "tag" }, "Hidden"), !fresh && t.access !== "everyone" && el("span", { cls: "tag" }, t.access === "soon" ? "Not open" : "Members")), form);
  };
  return [el("p", { cls: "muted" }, "Changes reach the app within seconds. No release needed."), ...topics.map((t) => editor(t)), editor({ id: "", title: "", line: "", guidance: "", access: "everyone", order: 50, enabled: true }, true)];
}

async function reports(status = "open") {
  const { reports: rows } = await api(`/reports?status=${status}`);
  const WHY = { wrong: "Wrong or misleading", harmful: "Harmful", offensive: "Offensive", private: "Too personal", other: "Something else" };
  const other = status === "open" ? "closed" : "open";
  return [el("div", { cls: "row" }, el("button", { cls: "btn quiet", type: "button", onclick: act(async () => { const kids = await reports(other); main.replaceChildren(el("h1", {}, "Reports"), ...kids); }) }, `Show ${other}`)),
    ...(rows.length ? rows.map((r) => el("article", { cls: "report" }, el("div", { cls: "row" }, el("h2", {}, WHY[r.reason]), el("span", { cls: "muted" }, when(r.at))), el("blockquote", {}, r.text), r.note && el("p", {}, `They added: ${r.note}`), status === "open" && el("div", {}, el("button", { cls: "btn", type: "button", onclick: act(async () => { await api(`/reports/${r.id}/close`, "POST"); go("Reports"); }, "Closed") }, "Mark as handled")))) : [el("p", { cls: "muted" }, status === "open" ? "No open reports." : "Nothing closed yet.")])];
}

async function settings() {
  const { settings: s } = await api("/settings");
  const num = (l, n, h) => input(l, n, s[n], h, { type: "number", min: 0, required: true });
  const form = el("form", { cls: "form", onsubmit: act(async () => {
    const f = new FormData(form), n = (k) => Number(f.get(k));
    await api("/settings", "PATCH", { chatEnabled: f.has("chatEnabled"), guestsAllowed: f.has("guestsAllowed"), reuseResults: f.has("reuseResults"), palmEnabled: f.has("palmEnabled"), guestPalm: n("guestPalm"), memberPalm: n("memberPalm"), notice: f.get("notice"), effort: f.get("effort"), verbosity: f.get("verbosity"), guestChat: n("guestChat"), memberChat: n("memberChat"), guestReading: n("guestReading"), memberReading: n("memberReading"), dailyTokenCap: n("dailyTokenCap"), noticeRate: n("noticeRate"), eraseClosedAfterDays: n("eraseClosedAfterDays") });
  }, "Saved") },
    el("h2", {}, "Availability"), check("Anka is answering", "chatEnabled", s.chatEnabled), check("People can start without an account", "guestsAllowed", s.guestsAllowed), check("Palm reading is offered", "palmEnabled", s.palmEnabled), input("Message shown while paused", "notice", s.notice, null, { maxlength: 200 }),
    el("h2", {}, "Voice"), el("p", { cls: "muted" }, "Models are chosen under AI."),
    el("div", { cls: "two" }, select("Thinking", "effort", s.effort, [["none", "None, fastest"], ["low", "Low"], ["medium", "Medium"], ["high", "High, slowest"]], "More thinking costs more and takes longer."), select("Length", "verbosity", s.verbosity, [["low", "Brief"], ["medium", "Medium"], ["high", "Long"]])),
    el("h2", {}, "Saving credits"), check("Reuse a saved result when someone brings exactly the same data", "reuseResults", s.reuseResults), el("p", { cls: "muted" }, "Name, birth date, details, question, month and instructions must all match. Once Anka has private notes on someone, their results are never shared."), el("div", {}, el("button", { cls: "btn quiet", type: "button", onclick: act(async () => { const { count } = await api("/results/clear", "POST"); toast(`Cleared ${count} saved results`); }) }, "Clear saved results")),
    el("h2", {}, "Daily limits per person"), el("div", { cls: "two" }, num("Messages, guest", "guestChat"), num("Messages, member", "memberChat"), num("Readings, guest", "guestReading"), num("Readings, member", "memberReading"), num("Palm readings, guest", "guestPalm"), num("Palm readings, member", "memberPalm")),
    num("Daily token ceiling for everyone", "dailyTokenCap", "Anka rests until midnight UTC once this is reached. 0 means no ceiling."),
    el("h2", {}, "Notifications"), num("People sent to per minute", "noticeRate", "They go out in batches of 200 with a rest in between. Lower this if the server feels slow while a big one is going out."),
    el("h2", {}, "Deleted accounts"), num("Erase deleted accounts after this many days", "eraseClosedAfterDays", "0 keeps them for good. Google Play and privacy laws in India and Europe expect a deleted account's data to be erased, so set a number before you publish."),
    el("div", {}, el("button", { cls: "btn", type: "submit" }, "Save")));
  return [form];
}

async function safety() {
  const { events } = await api("/safety");
  const WHAT = { crisis: "Someone in distress was shown help", refused: "A message was refused", injection: "Someone tried to change the rules", output: "A reply was withheld", leak: "A reply leaking instructions was stopped" };
  return [el("p", { cls: "muted" }, "What was triggered and when. The words are never recorded. The key is one-way and only shows when events come from the same person."), table(["What", "When", "Key"], events.map((e) => [WHAT[e.type] ?? e.type, when(e.at), e.userKey.slice(0, 8)]), "Nothing in the last 90 days.")];
}
async function log() {
  const { entries } = await api("/audit");
  return [table(["Who", "Did", "Details", "When", "From"], entries.map((e) => [e.admin, e.action, Object.entries(e.detail ?? {}).map(([k, v]) => `${k}: ${v}`).join(", ").slice(0, 160), when(e.at), e.ip ?? ""]), "No activity yet.")];
}

const notices = noticePages({ el, api, act, toast, table, stats, show, go, fmt, when, ago, nowrap, nameOf, status });
api("/me").then(({ email }) => shell(email)).catch(() => signIn());
