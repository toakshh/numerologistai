// Turns an uploaded palm photo into the only version we ever use or keep: turned
// upright, fingertips blurred away, and the fine ridges of the skin smoothed out
// so that no fingerprint or palm print can be taken from it. The creases that a
// palm reading looks at are many times wider than a ridge, and stay.

import sharp from "sharp";
import { HAND_SIDE, findHand, scaleHand } from "./engine/index.js";

sharp.cache(false); // photos never linger in memory
sharp.concurrency(2);
const SIDE = 1000;
const raw = (data, { width, height }) => sharp(data, { raw: { width, height, channels: 3 } });

/** base64 in, { base64, width, height, fingers, left } out. `left` is the share of ridge detail that remains, and `safe` whether that is too little to identify anyone. Null if it can't be opened. */
export async function protectPalm(base64) {
  let photo;
  try { photo = await sharp(Buffer.from(base64, "base64"), { limitInputPixels: 4_200_000, failOn: "error" }).rotate().resize({ width: SIDE, height: SIDE, fit: "inside", withoutEnlargement: true }).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true }); } catch { return null; }
  const { data, info } = photo, { width, height } = info;
  const small = await raw(data, info).resize({ width: HAND_SIDE, height: HAND_SIDE, fit: "inside" }).raw().toBuffer({ resolveWithObject: true });
  const hand = scaleHand(findHand(small.data, small.info.width, small.info.height, 3), width / small.info.width);
  // A palm is about 80 mm across and a ridge half a millimetre. Without a clear outline, assume the hand fills the picture and smooth more.
  const mm = hand ? hand.r / 40 : Math.min(width, height) / 95, soft = Math.max(1.3, mm * (hand ? 0.3 : 0.45)), strong = Math.max(12, mm * 5);
  const [smooth, gone] = await Promise.all([raw(data, info).blur(soft).raw().toBuffer(), raw(data, info).blur(strong).raw().toBuffer()]);
  const amount = new Float32Array(width * height);
  for (const s of hand?.spots ?? []) {
    const edge = s.r * 1.35;
    for (let y = Math.max(0, Math.floor(s.y - edge)); y < Math.min(height, s.y + edge); y++) for (let x = Math.max(0, Math.floor(s.x - edge)); x < Math.min(width, s.x + edge); x++) {
      const d = Math.hypot(x - s.x, y - s.y); if (d > edge) continue;
      const a = d < s.r ? 1 : (edge - d) / (edge - s.r), k = y * width + x; if (a > amount[k]) amount[k] = a;
    }
  }
  const out = Buffer.allocUnsafe(data.length);
  for (let k = 0, p = 0; k < amount.length; k++) { const a = amount[k], b = 1 - a; for (let c = 0; c < 3; c++, p++) out[p] = gone[p] * a + smooth[p] * b; }
  const after = ridges(out, width, height, mm), left = after / Math.max(1e-6, ridges(data, width, height, mm));
  return { base64: (await raw(out, info).jpeg({ quality: 82, mozjpeg: true }).toBuffer()).toString("base64"), width, height, fingers: hand?.tips.length ?? 0, left, safe: left < 0.15 || after < 12 };
}

/** Energy of detail as fine as skin ridges: what changes between neighbours half a millimetre apart. */
function ridges(px, w, h, mm) {
  const d = Math.max(1, Math.round(mm * 0.25)); let sum = 0, n = 0;
  for (let y = d; y < h - d; y += 2) for (let x = d; x < w - d; x += 2) { const p = (y * w + x) * 3 + 1, e = 4 * px[p] - px[p - d * 3] - px[p + d * 3] - px[p - d * w * 3] - px[p + d * w * 3]; sum += e * e; n++; }
  return sum / n;
}

/**
 * For the AI only: creases lifted out of the light and shade. Works on detail
 * between a crease and a whole hand in size, so nothing finer comes back.
 */
export async function liftCreases(base64) {
  const { data, info } = await sharp(Buffer.from(base64, "base64")).removeAlpha().raw().toBuffer({ resolveWithObject: true }), { width: w, height: h } = info;
  const [fine, broad] = await Promise.all([raw(data, info).blur(1.2).raw().toBuffer(), raw(data, info).blur(Math.min(w, h) / 70).raw().toBuffer()]);
  const out = Buffer.allocUnsafe(data.length);
  for (let p = 0; p < data.length; p++) { const d = fine[p] - broad[p], v = fine[p] + d * (d < 0 ? 2.6 : 0.6); out[p] = v < 0 ? 0 : v > 255 ? 255 : v; }
  return (await raw(out, info).jpeg({ quality: 88 }).toBuffer()).toString("base64");
}
