// Checks a photo without decoding it, so a hostile file never reaches an image
// library. Keeps only what is needed to show the picture: location, camera
// details, comments, and anything hidden after the end are left out.

const MAX_BYTES = 900_000, MIN_SIDE = 400, MAX_SIDE = 2000;

/** Returns { base64, width, height }, or null if it isn't a plain JPEG of a sensible size. */
export function cleanJpeg(text) {
  if (typeof text !== "string" || text.length < 2000 || text.length > MAX_BYTES * 1.4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return null;
  const b = Buffer.from(text, "base64");
  if (b.length > MAX_BYTES || b[0] !== 0xff || b[1] !== 0xd8) return null;
  const keep = [b.subarray(0, 2)];
  let at = 2, size = null;
  for (let guard = 0; guard < 200; guard++) {
    if (at + 4 > b.length || b[at] !== 0xff) return null;
    const mark = b[at + 1], length = b.readUInt16BE(at + 2), end = at + 2 + length;
    if (length < 2 || end > b.length) return null;
    if ([0xc0, 0xc1, 0xc2].includes(mark)) {
      if (length < 8 || size) return null;
      size = { height: b.readUInt16BE(at + 5), width: b.readUInt16BE(at + 7) };
    }
    if (mark === 0xda) { // the picture itself, up to its end mark
      const stop = b.lastIndexOf(Buffer.from([0xff, 0xd9]));
      if (!size || stop < end) return null;
      keep.push(b.subarray(at, stop + 2));
      const { width, height } = size;
      if (Math.min(width, height) < MIN_SIDE || Math.max(width, height) > MAX_SIDE) return null;
      return { base64: Buffer.concat(keep).toString("base64"), width, height };
    }
    const wanted = mark === 0xe0 || mark === 0xdb || mark === 0xc4 || mark === 0xdd || (mark >= 0xc0 && mark <= 0xc2) || (mark === 0xee && b.toString("latin1", at + 4, at + 9) === "Adobe");
    if (wanted) keep.push(b.subarray(at, end));
    at = end;
  }
  return null;
}
