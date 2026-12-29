// The one gate every uploaded picture passes. It reads the file's structure byte
// by byte, without an image library, so a hostile file never reaches one.
//
// The app and the console always send a fresh JPEG they have drawn themselves.
// So anything else is not a mistake: another kind of file, something hidden after
// the picture, or code tucked into its notes is refused and reported under
// Security. Notes that are only notes (place, camera) are left out. What passes is
// then drawn again from its pixels and saved under a random name of our own. The
// sender's file name is never asked for.

import { kindOf } from "./engine/filetype.js";

const CODE = /<\?php|<script|<svg|<html|<!doctype|<iframe|<%@|javascript:|\bon(load|error)\s*=|#!\/(bin|usr)|\b(eval|base64_decode|system|passthru|shell_exec)\s*\(|\$_(GET|POST|REQUEST|COOKIE)/i;
const PALM = { maxBytes: 900_000, minSide: 400, maxSide: 2000 };

/** Where the picture really ends, or -1. Follows the marks, so an end mark planted later is no use. */
function endOf(b, at) {
  for (;;) {
    const i = b.indexOf(0xff, at), mark = b[i + 1];
    if (i < 0 || mark === undefined) return -1;
    if (mark === 0xd9) return i + 2;
    if (mark === 0xff) { at = i + 1; continue; }
    if (mark === 0 || (mark >= 0xd0 && mark <= 0xd7)) { at = i + 2; continue; }
    // Pictures that sharpen as they load have more parts in between.
    if (![0xc4, 0xda, 0xdb, 0xdd].includes(mark) || i + 4 > b.length) return -1;
    at = i + 2 + b.readUInt16BE(i + 2);
  }
}

/** { base64, width, height } or { problem, hostile }. `hostile` means it can't have come from our own app. */
export function openJpeg(sent, { maxBytes, minSide, maxSide } = PALM) {
  const no = (problem, hostile = true) => ({ problem, hostile });
  if (typeof sent !== "string" || sent.length < 200) return no("empty", false);
  if (sent.length > maxBytes * 1.4) return no("too large", false);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(sent)) return no("not a file");
  const b = Buffer.from(sent, "base64"), kind = kindOf(b);
  if (b.length > maxBytes) return no("too large", false);
  if (kind !== "jpeg") return no(kind === "unknown" ? "not a picture" : `really a ${kind}`);
  const keep = [b.subarray(0, 2)];
  let at = 2, size = null;
  for (let guard = 0; guard < 200; guard++) {
    if (at + 4 > b.length || b[at] !== 0xff) return no("broken");
    const mark = b[at + 1], length = b.readUInt16BE(at + 2), end = at + 2 + length;
    if (length < 2 || end > b.length) return no("broken");
    if ([0xc0, 0xc1, 0xc2].includes(mark)) {
      if (length < 8 || size) return no("broken");
      size = { height: b.readUInt16BE(at + 5), width: b.readUInt16BE(at + 7) };
    }
    if (mark === 0xda) { // the picture itself
      const stop = endOf(b, end);
      if (!size || stop < 0) return no("broken");
      if (b.subarray(stop).some((v) => v !== 0)) return no("something hidden after the picture");
      const { width, height } = size;
      if (Math.min(width, height) < minSide || Math.max(width, height) > maxSide) return no("wrong size", false);
      keep.push(b.subarray(at, stop));
      return { base64: Buffer.concat(keep).toString("base64"), width, height };
    }
    const wanted = mark === 0xe0 || mark === 0xdb || mark === 0xc4 || mark === 0xdd || (mark >= 0xc0 && mark <= 0xc2) || (mark === 0xee && b.toString("latin1", at + 4, at + 9) === "Adobe");
    if ((!wanted || mark === 0xe0 || mark === 0xee) && CODE.test(b.toString("latin1", at + 4, end).replaceAll("\0", ""))) return no("code hidden in the picture's notes");
    if (wanted) keep.push(b.subarray(at, end));
    at = end;
  }
  return no("broken");
}
