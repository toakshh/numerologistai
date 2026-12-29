// The console's Notifications pages: the list, one notification, and writing one.

import { disguised, kindOf } from "./filetype.js";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const LANGS = { en: "English", hi: "Hindi", "hi-Latn": "Hinglish", bn: "Bengali", gu: "Gujarati", kn: "Kannada", mai: "Maithili", mr: "Marathi", ta: "Tamil", te: "Telugu", es: "Spanish", fr: "French" };
const ACTIVITY = { any: "However active", new: "Joined this week", active: "Used the app this week", quiet: "Not seen for two weeks" };
const ACCOUNT = { any: "Members and guests", members: "Members only", guests: "Guests only" };
const OPENS = { today: "Today", anka: "The chat with Anka", numbers: "Numbers", you: "You", inbox: "The notification itself" };
const HERE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const pad = (n) => String(n).padStart(2, "0");
const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const nth = (n) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
const list = (a) => new Intl.ListFormat("en").format(a);

const START = {
  General: { title: "Something new in the app", body: "", when: { repeat: "now" }, open: "inbox" },
  Daily: { title: "Good morning, {name}", body: "{today}", when: { repeat: "daily", time: "08:00", clock: "theirs" }, open: "today" },
  Weekly: { title: "A new week, {name}", body: "{today} Ask Anka what this week is good for.", when: { repeat: "weekly", days: [1], time: "08:00", clock: "theirs" }, open: "anka" },
  Monthly: { title: "Your month ahead, {name}", body: "{month}", when: { repeat: "monthly", day: 1, time: "09:00", clock: "theirs" }, open: "today" },
  Custom: { title: "", body: "", when: { repeat: "once", time: "10:00", clock: "theirs" }, open: "today" },
};
const BLANK = [["name", "Their name"], ["today", "Their day"], ["month", "Their month"], ["year", "Their year"]];

export function noticePages({ el, api, act, toast, table, stats, show, go, fmt, when, ago, nowrap, nameOf }) {
  const clockOf = (w) => (w.clock === "theirs" ? "their own time" : `${w.zone.split("/").at(-1).replaceAll("_", " ")} time`);
  const timing = (w) => (w.repeat === "now" ? "Straight away" : `${w.repeat === "once" ? `Once, ${dayName(w.date)}` : w.repeat === "daily" ? "Every day" : w.repeat === "weekly" ? `Every ${list([...w.days].sort().map((d) => DAYS[d]))}` : `Monthly, on the ${nth(w.day)}`} at ${w.time}, ${clockOf(w)}`);
  const dayName = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  const people = (a) => (a.kind === "everyone" ? "Everyone" : a.kind === "people" ? `${a.userIds.length} chosen ${a.userIds.length === 1 ? "person" : "people"}` : [a.account !== "any" && ACCOUNT[a.account], a.activity !== "any" && ACTIVITY[a.activity], a.langs.length && list(a.langs.map((l) => LANGS[l]))].filter(Boolean).join(", "));
  const state = (n) => {
    const r = n.last;
    if (n.status === "paused") return el("span", { cls: "tag" }, "Paused");
    if (n.status === "stopped") return el("span", { cls: "tag bad" }, "Stopped");
    if (r?.status === "open" && r.startedAt && r.nextAt <= Date.now() + 60_000) return el("span", { cls: "tag good" }, "Sending");
    if (n.status === "on") return el("span", { cls: "tag good" }, n.when.repeat === "now" ? "Sending" : "Scheduled");
    return el("span", { cls: "tag" }, r?.problem || r?.missed ? "Finished with problems" : "Sent");
  };
  const seen = (r) => (r.people ? `${fmt.format(r.seen)} (${Math.round((r.seen / r.people) * 100)}%)` : "0");
  const reachText = (r) => `${fmt.format(r.people)} ${r.people === 1 ? "person" : "people"}, ${r.phones === r.people ? "all" : fmt.format(r.phones)} with notifications on their phone`;
  const noPush = () => el("section", { cls: "banner" }, el("div", {}, el("h2", {}, "Phone notifications aren't set up yet"), el("p", {}, "Until then, people see these only inside the app, under the bell. Add a free Firebase key to the server to reach their phones: the README explains how, under Notifications.")));

  async function listPage() {
    const d = await api("/notices");
    return [
      !d.push && noPush(),
      el("div", { cls: "row" }, el("button", { cls: "btn", type: "button", onclick: act(() => write()) }, "Write a notification"), el("span", { cls: "muted" }, `Everyone is ${reachText(d.all)}.`)),
      table(["Message", "To", "When", "Last sent", "Seen", ""], d.notices.map((n) => [
        el("div", { cls: "note-cell" }, el("button", { cls: "link", type: "button", onclick: act(() => one(n.id)) }, n.title), el("div", { cls: "muted" }, n.body)),
        people(n.audience), [timing(n.when), n.nextDate && n.status === "on" && el("div", { cls: "muted" }, `Next: ${dayName(n.nextDate)}`)].filter(Boolean),
        n.last?.startedAt ? [nowrap(ago(n.last.startedAt)), el("div", { cls: "muted" }, `${fmt.format(n.last.people)} people`)] : "Not yet", n.last?.startedAt ? seen(n.last) : "", state(n)]), "Nothing sent yet. Write the first one."),
    ].filter(Boolean);
  }

  async function one(id) {
    const { notice: n, runs, people: chosen } = await api(`/notices/${id}`);
    n.last = runs[0];
    const doing = (action, label, done, cls = "quiet") => el("button", { cls: `btn ${cls}`, type: "button", onclick: act(async () => { await api(`/notices/${id}/${action}`, "POST"); if (action === "delete") go("Notifications"); else await one(id); }, done) }, label);
    const sure = (action, label, ask, done) => { const b = el("button", { cls: "btn danger", type: "button", onclick: act(async () => { if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = ask; return; } await api(`/notices/${id}/${action}`, "POST"); toast(done); if (action === "delete") go("Notifications"); else await one(id); }) }, label); return b; };
    const live = ["on", "paused"].includes(n.status);
    const RUN = { open: "Under way", done: "Sent", stopped: "Stopped" };
    show(el("div", { cls: "row" }, el("button", { cls: "btn quiet", type: "button", onclick: () => go("Notifications") }, "Back")),
      el("div", { cls: "row" }, el("h1", {}, n.title), state(n)),
      el("div", { cls: "note-one" }, el("div", { cls: "note-facts" }, el("p", {}, n.body),
        el("dl", {}, [["To", people(n.audience)], ["When", timing(n.when)], n.status === "on" && n.nextDate && ["Next", dayName(n.nextDate)], n.when.until && ["Until", dayName(n.when.until)], ["Opens", OPENS[n.open]], ["Written by", `${n.createdBy}, ${when(n.createdAt)}`]].filter(Boolean).map(([k, v]) => el("div", {}, el("dt", {}, k), el("dd", {}, v))))),
      n.picture && el("img", { cls: "note-pic", src: `/media/${n.picture}.jpg`, alt: "The picture sent with it" })),
      el("div", { cls: "row" },
        live && n.when.repeat !== "now" && el("button", { cls: "btn", type: "button", onclick: act(() => write({ notice: n, chosen, edit: true })) }, "Change"),
        live && n.when.repeat !== "now" && (n.status === "paused" ? doing("resume", "Resume", "Resumed") : doing("pause", "Pause", "Paused")),
        el("button", { cls: "btn quiet", type: "button", onclick: act(() => write({ notice: n, chosen })) }, "Copy to a new one"),
        live && sure("stop", "Stop", "Stop it for good? Press again", "Stopped"), !live && sure("delete", "Remove from this list", "Remove it? Press again", "Removed")),
      chosen.length ? el("details", {}, el("summary", {}, `The ${chosen.length} chosen`), el("div", { cls: "chips pad" }, chosen.map((u) => el("span", { cls: "tag" }, nameOf(u))))) : null,
      el("h2", {}, "Each time it went out"),
      table(["Date", "Status", "People", "On their phone", "Seen", "Notes"], runs.map((r) => [nowrap(dayName(r.on)), [RUN[r.status], r.waiting > 0 && el("div", { cls: "muted" }, r.nextAt > Date.now() ? `Waiting for ${r.waiting} time ${r.waiting === 1 ? "zone" : "zones"}` : "Sending now")].filter(Boolean), fmt.format(r.people), fmt.format(r.phones), seen(r), [r.missed ? `${fmt.format(r.missed)} missed because the server was off. ` : "", r.failed ? `${fmt.format(r.failed)} phones couldn't be reached. ` : "", r.problem].join("")]), "It hasn't gone out yet."),
      Object.keys(n.texts ?? {}).length ? el("details", {}, el("summary", {}, "In other languages"), el("div", { cls: "pad" }, table(["Language", "Title", "Message"], Object.entries(n.texts).map(([l, x]) => [LANGS[l], x.title, x.body]), ""))) : n.translate ? el("p", { cls: "muted" }, "The translations couldn't be made, so it goes out in English. Save it again to retry.") : null);
  }

  /** Shrinks the picture here first, so a phone photo doesn't have to be uploaded whole. */
  async function upload(file) {
    if (file.size > 30e6) throw new Error("That picture is too large.");
    if (disguised(file.name)) throw new Error("That file's name looks like a disguised program. Rename it if you're sure it's a picture.");
    const kind = kindOf(new Uint8Array(await file.slice(0, 512).arrayBuffer()));
    if (!["jpeg", "png", "webp"].includes(kind)) throw new Error(kind === "unknown" ? "That isn't a picture." : `Whatever its name says, that file is really a ${kind}. Use a JPEG, PNG or WebP.`);
    const bmp = await createImageBitmap(file).catch(() => { throw new Error("That file can't be read as a picture."); });
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)), c = el("canvas", { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) }), x = c.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height);
    return api("/pictures", "POST", { image: c.toDataURL("image/jpeg", 0.9).split(",")[1] });
  }

  async function write({ notice, chosen = [], people: first, edit = false, fresh = !notice } = {}) {
    const [{ sample, push }, { users: latest }] = await Promise.all([api("/notices"), api("/users?list=all")]);
    const soon = new Date(Date.now() + 864e5);
    const base = { picture: null, translate: true, audience: first ? { kind: "people", userIds: first.map((u) => u.id) } : { kind: "everyone" }, ...(first ? START.Custom : START.Daily), ...(first ? { when: { repeat: "now" }, title: "" } : {}), ...(notice ? structuredClone(notice) : {}) };
    const picked = new Map([...chosen, ...(first ?? [])].map((u) => [u.id, u]));
    let picture = base.picture;
    const pick = (options, value, more = {}) => el("select", more, Object.entries(options).map(([v, l]) => el("option", { value: v, selected: v === value }, l)));
    const box = (label, on, value) => el("label", { cls: "check" }, el("input", { type: "checkbox", checked: on, value }), label);
    const field = (label, input, hint) => el("label", {}, label, input, hint && el("small", {}, hint));

    // words
    const title = el("input", { maxlength: 80, required: true, value: base.title }), body = el("textarea", { maxlength: 300, rows: 3, required: true, value: base.body });
    let last = body;
    for (const f of [title, body]) f.addEventListener("focus", () => { last = f; });
    const blanks = el("div", { cls: "row" }, el("span", { cls: "muted" }, "Put in:"), BLANK.map(([k, l]) => el("button", { type: "button", cls: "btn quiet small", onclick: () => { const put = `{${k}}`; if (last.value.length + put.length > last.maxLength) return toast("There's no room for that."); last.setRangeText(put, last.selectionStart, last.selectionEnd, "end"); last.focus(); draw(); } }, l)));
    const translate = box("Send it in each person's language", base.translate), opens = pick(OPENS, base.open);
    const file = el("input", { type: "file", accept: "image/jpeg,image/png,image/webp" }), noPicture = el("button", { type: "button", cls: "btn quiet small", onclick: () => { picture = null; file.value = ""; draw(); } }, "Remove picture");
    file.addEventListener("change", act(async () => { if (!file.files[0]) return; file.disabled = true; try { picture = (await upload(file.files[0])).id; } finally { file.disabled = false; } draw(); }));

    // who
    const a = base.audience, g = a.kind === "group" ? a : { account: "any", activity: "any", langs: [] };
    const kind = pick({ everyone: "Everyone", group: "A group", people: "People I choose" }, a.kind), account = pick(ACCOUNT, g.account), activity = pick(ACTIVITY, g.activity);
    const langs = el("div", { cls: "ticks" }, Object.entries(LANGS).map(([v, l]) => box(l, g.langs.includes(v), v)));
    const group = el("div", { cls: "form" }, el("div", { cls: "two" }, field("Account", account), field("Activity", activity)), el("fieldset", {}, el("legend", {}, "App language"), langs, el("small", { cls: "muted" }, "Leave all of them empty for any language.")));
    const chips = el("div", { cls: "chips" }), paste = el("textarea", { rows: 2, maxlength: 25_000, placeholder: "Emails or user IDs, separated by commas or lines" });
    const choices = el("div", { cls: "ticks wide" }, latest.map((u) => { const c = box(`${nameOf(u)}, seen ${ago(u.lastSeenAt)}`, picked.has(u.id), u.id); c.firstChild.addEventListener("change", (e) => { if (e.target.checked) picked.set(u.id, u); else picked.delete(u.id); draw(); count(); }); return c; }));
    const chooser = el("div", { cls: "form" }, chips, field("Add people", paste), el("div", {}, el("button", { type: "button", cls: "btn quiet", onclick: act(async () => {
      if (!paste.value.trim()) return;
      const r = await api("/notices/find", "POST", { list: paste.value }); r.people.forEach((u) => picked.set(u.id, u)); paste.value = r.missing.join("\n");
      toast(r.missing.length ? `Added ${r.people.length}. ${r.missing.length} not found, left in the box.` : `Added ${r.people.length}`); draw(); count();
    }) }, "Add")), el("details", {}, el("summary", {}, "Pick from the latest people"), el("div", { cls: "pad" }, choices)));
    const reachOut = el("p", { cls: "muted", role: "status" });

    // when
    const w = { time: "08:00", clock: "theirs", days: [1], day: 1, ...base.when };
    const repeat = pick({ ...(edit ? {} : { now: "Now" }), once: "Once, later", daily: "Every day", weekly: "Every week", monthly: "Every month" }, w.repeat);
    const day = el("input", { type: "date", value: w.repeat === "once" && w.date >= isoDay(new Date()) ? w.date : isoDay(soon), min: isoDay(new Date()) }), hour = el("input", { type: "time", value: w.time, required: true });
    const clock = pick({ theirs: "By each person's own clock", zone: `By the clock in ${HERE.split("/").at(-1).replaceAll("_", " ")}` }, w.clock);
    const days = el("div", { cls: "ticks" }, [1, 2, 3, 4, 5, 6, 0].map((d) => box(DAYS[d], w.days.includes(d), d)));
    const ofMonth = el("input", { type: "number", min: 1, max: 31, value: w.day });
    const from = el("input", { type: "date", value: w.repeat !== "once" ? w.date ?? "" : "" }), until = el("input", { type: "date", value: w.until ?? "" });
    const rows = { day: field("Date", day), hour: field("Time", hour), clock: field("Whose time", clock), days: el("fieldset", {}, el("legend", {}, "On"), days), ofMonth: field("Day of the month", ofMonth, "In a shorter month it goes out on the last day."), from: field("Starting", from, "Optional"), until: field("Ending", until, "Optional") };

    const ticked = (n) => [...n.querySelectorAll("input:checked")].map((i) => i.value);
    const audienceNow = () => (kind.value === "people" ? { kind: "people", userIds: [...picked.keys()] } : kind.value === "group" ? { kind: "group", account: account.value, activity: activity.value, langs: ticked(langs) } : { kind: "everyone" });
    const whenNow = () => {
      const r = repeat.value; if (r === "now") return { repeat: r };
      const o = { repeat: r, time: hour.value, clock: clock.value, zone: base.when.zone && edit ? base.when.zone : HERE };
      if (r === "once") return { ...o, date: day.value };
      return { ...o, ...(r === "weekly" ? { days: ticked(days).map(Number) } : r === "monthly" ? { day: Number(ofMonth.value) } : {}), ...(from.value ? { date: from.value } : {}), ...(until.value ? { until: until.value } : {}) };
    };

    // what it looks like
    const card = el("div", { cls: "phone-note" }), send = el("button", { cls: "btn", type: "submit" });
    const filled = (s) => s.replace(/\{(\w+)\}/g, (all, k) => sample[k] ?? all);
    function draw() {
      card.replaceChildren(el("div", { cls: "phone-top" }, el("i", {}), "Numerologist AI"), el("b", {}, filled(title.value) || "Title"), el("p", {}, filled(body.value) || "Message"), ...(picture ? [el("img", { src: `/media/${picture}.jpg`, alt: "" })] : []));
      noPicture.hidden = !picture; group.hidden = kind.value !== "group"; chooser.hidden = kind.value !== "people";
      const r = repeat.value; rows.day.hidden = r !== "once"; rows.hour.hidden = rows.clock.hidden = r === "now"; rows.days.hidden = r !== "weekly"; rows.ofMonth.hidden = r !== "monthly"; rows.from.hidden = rows.until.hidden = r === "now" || r === "once";
      chips.replaceChildren(...(picked.size ? [...picked.values()].map((u) => el("span", { cls: "tag" }, nameOf(u), " ", el("button", { type: "button", cls: "x", "aria-label": `Remove ${nameOf(u)}`, onclick: () => { picked.delete(u.id); draw(); count(); } }, "×"))) : [el("span", { cls: "muted" }, "Nobody chosen yet.")]));
      delete send.dataset.sure; send.textContent = r === "now" ? "Send now" : edit ? "Save changes" : "Schedule it";
    }
    let asked = 0, reached = null;
    async function count() { const mine = ++asked, r = await api("/notices/reach", "POST", { audience: audienceNow() }).catch(() => null); if (mine === asked && r) { reached = r; reachOut.textContent = r.people ? `Reaches ${reachText(r)}.` : "Reaches nobody yet."; } }

    const form = el("form", { cls: "form", oninput: draw, onchange: () => { draw(); count(); }, onsubmit: act(async () => {
      if (repeat.value === "now" && !send.dataset.sure) { await count(); send.dataset.sure = "1"; send.textContent = `Send to ${fmt.format(reached?.people ?? 0)} ${reached?.people === 1 ? "person" : "people"}? Press again`; return; }
      const sent = { title: title.value, body: body.value, picture, open: opens.value, translate: translate.firstChild.checked, audience: audienceNow(), when: whenNow() };
      send.textContent = sent.translate ? "Translating and saving" : "Saving";
      try { const { id } = edit ? await api(`/notices/${notice.id}`, "PUT", sent) : await api("/notices", "POST", sent); toast(repeat.value === "now" ? "On its way" : edit ? "Changed" : "Scheduled"); await one(id); } catch (e) { draw(); throw e; }
    }) },
      fresh && el("div", { cls: "row" }, el("span", { cls: "muted" }, "Start from:"), Object.keys(START).map((k) => el("button", { type: "button", cls: "btn quiet small", onclick: act(() => write({ notice: { ...START[k], when: { ...START[k].when }, picture, translate: translate.firstChild.checked, audience: audienceNow().kind === "people" && !picked.size ? { kind: "everyone" } : audienceNow() }, chosen: [...picked.values()], fresh: true })) }, k))),
      el("h2", {}, "What it says"), field("Title", title), field("Message", body), blanks,
      field("Picture", file, "Optional. A wide picture, twice as wide as it is tall, looks best."), el("div", {}, noPicture),
      el("div", {}, translate, el("small", { cls: "muted" }, "Written in English here, and translated once when you save. You can read every translation afterwards.")), field("Tapping it opens", opens),
      el("h2", {}, "Who gets it"), field("Send to", kind), group, chooser, reachOut,
      el("h2", {}, "When"), el("div", { cls: "two" }, field("How often", repeat), rows.day, rows.hour, rows.clock, rows.ofMonth, rows.from, rows.until), rows.days,
      el("div", { cls: "row" }, send, el("button", { type: "button", cls: "btn quiet", onclick: () => (edit ? act(() => one(notice.id))() : go("Notifications")) }, "Cancel")));
    show(el("h1", {}, edit ? "Change the notification" : "Write a notification"), !push && noPush(), el("div", { cls: "note-write" }, form, el("aside", {}, el("h2", {}, "How it looks"), card, el("p", { cls: "muted" }, "Filled in for Meera, an invented person."))));
    draw(); count();
  }

  return { list: listPage, one, write };
}
