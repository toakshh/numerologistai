import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import sharp from "sharp";
import { createApp } from "../app.js";
import { hashPassword, newTotpSecret, seal, totp } from "../crypto.js";
import { collection } from "../db.js";
import { disguised, kindOf } from "../engine/filetype.js";
import { openJpeg } from "../jpeg.js";
import { _reset, flushAttacks } from "../shield.js";

const app = createApp(), X = ["X-Requested-With", "nai-admin"], secret = newTotpSecret(); let cookie;
const px = sharp({ create: { width: 800, height: 600, channels: 3, background: "#884422" } }), jpeg = await px.clone().jpeg().toBuffer();
const segment = (mark, data) => { const b = Buffer.alloc(4 + data.length); b[0] = 0xff; b[1] = mark; b.writeUInt16BE(data.length + 2, 2); Buffer.from(data).copy(b, 4); return b; };
const withNote = (mark, words) => Buffer.concat([jpeg.subarray(0, 2), segment(mark, words), jpeg.subarray(2)]);
const PHP = "<?php system($_GET['c']); ?>", pad = Buffer.alloc(3000, 0x41);
const ATTACKS = {
  "a program renamed to .jpg": Buffer.concat([Buffer.from("MZ\x90\0"), pad]), "a Linux program": Buffer.concat([Buffer.from("\x7fELF", "latin1"), pad]),
  "a PHP script": Buffer.from(PHP + pad), "a shell script": Buffer.from("#!/bin/sh\nrm -rf /\n" + pad), "a web page": Buffer.from("<!DOCTYPE html><script>alert(1)</script>" + pad),
  "an SVG with a script": Buffer.from(`<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><script>alert(1)</script></svg>` + " ".repeat(200)),
  "a zip": Buffer.concat([Buffer.from("PK\x03\x04"), pad]), "a PDF": Buffer.concat([Buffer.from("%PDF-1.7\n"), pad]), "a GIF with a script (GIFAR)": Buffer.from(`GIF89a/*${pad}*/=1;alert(1)`),
  "a real GIF": await px.clone().gif().toBuffer(), "a real TIFF": await px.clone().tiff().toBuffer(), "a real PNG, sent past the app": await px.clone().png().toBuffer(),
  "PHP after the picture": Buffer.concat([jpeg, Buffer.from(PHP)]), "a zip after the picture": Buffer.concat([jpeg, Buffer.from("PK\x03\x04"), pad]),
  "PHP after the picture, with a second end mark": Buffer.concat([jpeg, Buffer.from(PHP), Buffer.from([0xff, 0xd9])]),
  "PHP in a comment": withNote(0xfe, PHP), "a script in the camera notes": withNote(0xe1, "Exif\0\0<script>fetch('//x')</script>"), "PHP spread out with zeros": withNote(0xe1, "Exif\0\0" + [...PHP].join("\0")),
  "only the first bytes of a JPEG": Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(PHP), pad]), "a picture cut short": jpeg.subarray(0, Math.floor(jpeg.length / 2)),
};
test.beforeEach(() => _reset());
test.before(async () => {
  await collection("admins").insertOne({ id: "u1", email: "u@example.test", passwordHash: await hashPassword("a long password"), totp: seal(secret, "u1") });
  cookie = (await request(app).post("/admin/api/login").set(...X).send({ email: "u@example.test", password: "a long password", code: totp(secret, Math.floor(Date.now() / 30000)) }).expect(200)).headers["set-cookie"][0].split(";")[0];
});
const send = (b) => request(app).post("/admin/api/pictures").set(...X).set("Cookie", cookie).send({ image: b.toString("base64"), name: "../../evil.php" });

test("a real picture passes, is drawn again, and gets a name of our own", async () => {
  const noted = withNote(0xe1, "Exif\0\0GPS 18.5204"), { body } = await send(noted).expect(201);
  assert.match(body.id, /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/); const kept = JSON.stringify(await collection("pictures").find()); assert.ok(!kept.includes("evil") && !kept.includes(noted.toString("base64").slice(0, 200)));
  const got = await request(app).get(`/media/${body.id}.jpg`).expect(200).expect("Content-Type", "image/jpeg").expect("X-Content-Type-Options", "nosniff").expect("Content-Security-Policy", /sandbox/); assert.ok(!got.body.includes("18.5204"));
  for (const odd of [`${body.id}.php`, `${body.id}.jpg.php`, `${body.id}.php.jpg`, `${body.id}.jpg%00.php`, "..%2f.env.jpg"]) assert.notEqual((await request(app).get(`/media/${odd}`)).status, 200, odd);
  assert.ok((await send(await px.clone().jpeg({ progressive: true }).toBuffer())).status === 201); // pictures that sharpen as they load are fine
});
for (const [name, file] of Object.entries(ATTACKS)) test(`refused: ${name}`, async () => {
  const before = await collection("pictures").count(); assert.ok(openJpeg(file.toString("base64")).hostile);
  await send(file).expect(422); assert.equal(await collection("pictures").count(), before);
  await flushAttacks(); assert.ok((await collection("attacks").find({ type: "file" })).length > 0); // and it shows under Security
});
test("someone who keeps sending disguised files is blocked", async () => {
  for (let i = 0; i < 5; i++) await send(ATTACKS["a PHP script"]); await new Promise((r) => setTimeout(r, 30));
  await request(app).get("/api/status").expect(403);
});
test("what a file is comes from its bytes, and trick names are noticed", () => {
  assert.equal(kindOf(jpeg), "jpeg"); assert.equal(kindOf(ATTACKS["a program renamed to .jpg"]), "program"); assert.equal(kindOf(Buffer.from("\0\0\0\x18ftypheic")), "heic"); assert.equal(kindOf(new Uint8Array(0)), "unknown");
  for (const bad of ["photo.php.jpg", "photo.jpg.exe", "photo.jpg.PHP", "me.phtml.png", "a.svg", "x.jpg%00.php", "photo\u202egpj.exe", "photo.jpg\0.php", "p.php .jpg"]) assert.ok(disguised(bad), bad);
  for (const ok of ["photo.jpg", "IMG_20261229_155400.jpg", "WhatsApp Image 2026-12-29 at 9.10.22 PM.jpeg", "1000012345", "my.holiday.photo.png", ""]) assert.ok(!disguised(ok), ok);
});
