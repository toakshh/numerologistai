import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { createApp } from "../app.js";
import { judge } from "../brain/eyes.js";
import { contextBlock } from "../brain/context.js";
import { collection } from "../db.js";
import { PALM_FIELDS, PALM_TEXT, TRAITS, buildChart, comparePalm, forecast, matchedTimes } from "../engine/index.js";
import { cleanJpeg } from "../jpeg.js";
import { saveSettings } from "../settings.js";
import { liftCreases, protectPalm } from "../photo.js";
import { _reset } from "../shield.js";
import { GROUNDS, SKINS, drawHand, toJpeg } from "./hands.mjs";
import sharp from "sharp";

const app = createApp(), TZ = "Asia/Kolkata", big = "a".repeat(3000);
test.beforeEach(() => _reset());
const part = (mark, data) => { const b = Buffer.alloc(4 + data.length); b[0] = 0xff; b[1] = mark; b.writeUInt16BE(data.length + 2, 2); Buffer.from(data).copy(b, 4); return b; };
/** The smallest thing shaped like a JPEG, with whatever is put inside it. */
const jpeg = ({ w = 1000, h = 1200, extra = [], tail = "", body = big } = {}) => Buffer.concat([Buffer.from([0xff, 0xd8]), part(0xe0, "JFIF\0"), ...extra, part(0xc0, [8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0]), part(0xda, [1, 1, 0, 0, 63, 0]), Buffer.from(body), Buffer.from([0xff, 0xd9]), Buffer.from(tail)]).toString("base64");
const drawn = drawHand({ w: 600, h: 800 });
const [L, R] = (await Promise.all([toJpeg(drawn), toJpeg(drawHand({ w: 600, h: 800, skin: SKINS.brown, turn: 12, seed: 4 }))])).map((b) => b.toString("base64"));
async function guest(over = {}) {
  const { body } = await request(app).post("/api/guest").send({ accepted: true, tz: TZ }).expect(201), auth = (r) => r.set("Authorization", `Bearer ${body.token}`);
  const person = (await auth(request(app).post("/api/people")).send({ fullName: "Meera Raghunathan", dob: "1994-10-16", tradition: "indian", isSelf: true, tz: TZ, ...over }).expect(201)).body.person;
  return { auth, person, send: (b = {}, id = person.id) => auth(request(app).post(`/api/people/${id}/palm`)).send({ left: L, right: R, writes: "right", agreed: true, ...b }) };
}

test("a photo keeps its picture and loses everything hidden in it", () => {
  const secret = "GPS 18.5204 73.8567", ok = cleanJpeg(jpeg({ extra: [part(0xe1, `Exif\0\0${secret}`), part(0xfe, "<script>alert(1)</script>")], tail: "PK\u0003\u0004<?php evil" }));
  const out = Buffer.from(ok.base64, "base64").toString("latin1"); assert.equal(ok.width, 1000);
  for (const s of [secret, "<script>", "<?php"]) assert.ok(!out.includes(s)); assert.ok(out.includes(big));
  for (const bad of [null, "", "hello", "<svg onload=x>".repeat(300), Buffer.from(`\x89PNG${big}`, "latin1").toString("base64"), jpeg({ w: 50 }), jpeg({ w: 60_000 }), jpeg().slice(0, 2400), Buffer.from(`GIF89a${big}`).toString("base64"), "A".repeat(3_000_000)]) assert.equal(cleanJpeg(bad), null);
});
test("a palm is read, and only the processed photos are kept, encrypted", async () => {
  const g = await guest(), r = await g.send({ details: { left: { takenAt: "2026-12-29T15:54:00", model: "ONEPLUS A6010", lat: 18.52, lon: 73.85 }, right: { model: "<script>alert(1)</script>", lat: 9999 } } }).expect(200);
  assert.equal(r.body.person.palm.writes, "right"); for (const [k, v] of Object.entries(r.body.person.palm.hands.left)) assert.ok([...PALM_FIELDS[k], "unsure"].includes(v));
  const everything = JSON.stringify(await Promise.all(["people", "messages", "activity", "metrics", "results", "events"].map((n) => collection(n).find()))); assert.ok(!everything.includes(L.slice(200, 260)) && !everything.includes("heartEnds"));
  const kept = await collection("palmPhotos").find(); assert.equal(kept.length, 1); assert.ok(!JSON.stringify(kept).includes(L.slice(200, 260)));
  const mine = (await g.auth(request(app).get(`/api/people/${g.person.id}/palm`)).expect(200)).body; assert.notEqual(mine.photos.left.image, L); assert.ok(!JSON.stringify(kept).includes(mine.photos.left.image.slice(400, 460))); assert.deepEqual(mine.photos.left.details, { takenAt: "2026-12-29T15:54:00", model: "ONEPLUS A6010", lat: 18.52, lon: 73.85 }); assert.deepEqual(mine.photos.right.details, {});
  await (await guest()).auth(request(app).get(`/api/people/${g.person.id}/palm`)).expect(200).then((x) => assert.equal(x.body.photos, null)); // nobody else's
  await g.send().expect(200); assert.equal(await collection("palmPhotos").count({ userId: kept[0].userId }), 1); // new photos replace old ones
  // It survives an edit, comes back with the profile and the export, and goes when asked.
  assert.ok((await g.auth(request(app).patch(`/api/people/${g.person.id}`)).send({ work: "Architect" }).expect(200)).body.person.palm);
  assert.ok((await g.auth(request(app).get("/api/me/export"))).body.people[0].palm);
  await g.auth(request(app).delete(`/api/people/${g.person.id}/palm`)).expect(200); assert.equal((await g.auth(request(app).get("/api/me"))).body.people[0].palm, undefined); assert.equal(await collection("palmPhotos").count({ userId: kept[0].userId }), 0);
});
test("only one's own hands, with consent, signed in, and within the limits", async () => {
  const g = await guest(); await g.send({ agreed: false }).expect(422); await g.send({ writes: "foot" }).expect(422); await g.send({ left: "nope" }).expect(422); await g.send({ right: L }).expect(422); await g.send({ extra: 1 }).expect(422);
  const child = (await g.auth(request(app).post("/api/people")).send({ fullName: "Anvi Raghunathan", dob: "2015-01-01", tradition: "indian", isSelf: false, tz: TZ })).body.person; await g.send({}, child.id).expect(403);
  await request(app).post(`/api/people/${g.person.id}/palm`).send({ left: L, right: R, writes: "right", agreed: true }).expect(401); await (await guest()).send({}, g.person.id).expect(404);
  await g.send({ left: "A".repeat(3_000_000) }).expect(400);
  await g.send().expect(200); await g.send().expect(200); await g.send().expect(429);
  await saveSettings({ palmEnabled: false }); await (await guest()).send().expect(503); await saveSettings({ palmEnabled: true });
});
test("what two looks disagree on is dropped, and bad photos are explained", () => {
  const hand = (over = {}) => ({ isPalm: true, sharp: true, side: "left", child: false, shape: "earth", heart: "curved", heartEnds: "index", head: "straight", headLength: "long", start: "joined", life: "wide", fate: "clear", sun: "faint", thumb: "wide", ...over });
  const photos = [{ side: "left" }, { side: "right" }], right = { side: "right" }, look = (a = {}, b = {}) => ({ first: hand(a), second: hand({ ...right, ...b }) });
  const { hands } = judge(photos, [look(), look({ heart: "straight" })]); assert.equal(hands.left.heart, "unsure"); assert.equal(hands.left.fate, "clear"); assert.equal(hands.right.heart, "curved"); assert.ok(!("child" in hands.left));
  assert.deepEqual(judge(photos, [look(), look({}, { isPalm: false })]), { problem: "not-palm", side: "right" }); assert.equal(judge(photos, [look({ child: true }), look()]).problem, "child");
  assert.equal(judge(photos, [look({ sharp: false }), look({ sharp: false })]).problem, "blurry"); assert.equal(judge(photos, [look({}, { side: "left" }), look({}, { side: "left" })]).problem, "same-hand");
  const none = Object.fromEntries(Object.keys(PALM_FIELDS).map((k) => [k, "unsure"])); assert.equal(judge(photos, [look(none), look(none)]).problem, "faint");
});
test("a match needs both readings, and every one can show why", () => {
  const p = { fullName: "Meera Raghunathan", dob: "1994-10-16", tradition: "indian" }, chart = buildChart(p, "2026-12-29"), base = Object.fromEntries(Object.keys(PALM_FIELDS).map((k) => [k, "unsure"]));
  const palm = (over) => ({ writes: "right", hands: { left: { ...base }, right: { ...base, ...over } } });
  const same = comparePalm(chart, palm({ head: "straight", headLength: "long" })); assert.deepEqual(same.matched.map((r) => r.id), ["clear"]); assert.ok(same.matched[0].seen.length && same.matched[0].from.length);
  const other = comparePalm(chart, palm({ head: "sloping" })); assert.equal(other.matched.length, 0); assert.equal(other.differ[0].other.id, "clear");
  assert.deepEqual(comparePalm(chart, palm({})), { matched: [], differ: [], palmOnly: [] }); assert.equal(comparePalm(chart, null), null);
  const f = forecast(p, chart, "2026-12-29"); for (const t of matchedTimes(same, f)) assert.equal(t.from, f.best[t.area].from);
  for (const [k, v] of Object.entries(PALM_FIELDS)) for (const x of v) assert.equal(PALM_TEXT[k][x].length, 2);
  for (const t of Object.values(TRAITS)) for (const [k, v] of Object.entries(t.palm)) for (const x of Object.keys(v)) assert.ok(PALM_FIELDS[k].includes(x));
  assert.ok(!/health|illness|live long|lifespan|death|marriage|children/i.test(JSON.stringify([PALM_TEXT, TRAITS])));
  const block = contextBlock({ person: { ...p, isSelf: true, palm: palm({ head: "straight", headLength: "long" }) }, chart, today: "2026-12-29" }); assert.match(block, /PALM \(seen/); assert.match(block, /Matched, both readings say it: Clear-headed/);
  assert.ok(!contextBlock({ person: { ...p, isSelf: true }, chart, today: "2026-12-29" }).includes("PALM"));
});

/** How much detail as fine as a skin ridge there is around a point. */
const fine = async (base64, points, w) => { const { data, info } = await sharp(Buffer.from(base64, "base64")).raw().toBuffer({ resolveWithObject: true }), s = info.width / w; return points.map((p) => { let e = 0, n = 0; for (let y = Math.round((p.y - p.r * 0.6) * s); y < (p.y + p.r * 0.6) * s; y++) for (let x = Math.round((p.x - p.r * 0.6) * s); x < (p.x + p.r * 0.6) * s; x++) { if (x < 1 || y < 1 || x >= info.width - 1 || y >= info.height - 1) continue; const k = (y * info.width + x) * 3 + 1; e += (4 * data[k] - data[k - 3] - data[k + 3] - data[k - info.width * 3] - data[k + info.width * 3]) ** 2; n++; } return e / n; }); };
test("no fingerprint survives, on any skin, and the creases do", async () => {
  for (const [i, skin] of Object.values(SKINS).entries()) {
    const hand = drawHand({ skin, ground: Object.values(GROUNDS)[i % 5], turn: i * 7 - 15, spread: i % 3 ? 1 : 0, w: 600, h: 800, seed: i + 2 }), from = (await toJpeg(hand, 95)).toString("base64"), out = await protectPalm(from);
    assert.ok(out.safe, `skin ${i}: ${out.left}`); const palm = { x: 300, y: 540, r: 60 }, before = await fine(from, [...hand.tips, palm], 600), after = await fine(out.base64, [...hand.tips, palm], 600), lifted = await fine(await liftCreases(out.base64), hand.tips, 600);
    after.forEach((a, k) => assert.ok(a < before[k] * 0.05, `skin ${i}, place ${k}: ${a} of ${before[k]}`)); lifted.forEach((a, k) => assert.ok(a < before[k] * 0.05, `lifting brought ridges back at ${k}`));
    const { data, info } = await sharp(Buffer.from(out.base64, "base64")).raw().toBuffer({ resolveWithObject: true }), col = Math.round(info.width / 2), green = (y) => data[(Math.round(y * info.height / 800) * info.width + col) * 3 + 1];
    const crease = 800 * 0.62 - 0.25 * hand.R; assert.ok((green(crease - 14) + green(crease + 14)) / 2 - green(crease) > 8, `skin ${i}: the crease is still there`);
  }
  assert.equal(await protectPalm(Buffer.from("not a photo at all").toString("base64")), null);
});
