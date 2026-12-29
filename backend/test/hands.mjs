// Draws a hand, for tests: skin of any colour, creases, and fingerprint ridges.
import sharp from "sharp";

export const SKINS = { pale: [243, 208, 187], light: [224, 178, 148], tan: [198, 146, 108], brown: [156, 106, 74], dark: [106, 70, 50], deep: [74, 49, 37] };
export const GROUNDS = { white: [236, 236, 233], grey: [140, 143, 148], black: [28, 29, 32], blue: [70, 98, 140], green: [88, 122, 84], wood: [150, 118, 84], beige: [214, 200, 178] };

/** Finger angles in degrees from straight up, lengths in palm widths. `spread` 0 keeps the fingers together. */
export function drawHand({ skin = SKINS.tan, ground = GROUNDS.grey, w = 900, h = 1200, turn = 0, spread = 1, scale = 1, light = 0, seed = 1 } = {}) {
  const R = Math.min(w, h) * 0.215 * scale, cx = w / 2, cy = h * 0.62, rad = (d) => (d * Math.PI) / 180, px = Buffer.alloc(w * h * 3);
  let s = seed; const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const at = (x, y) => { const c = Math.cos(rad(turn)), k = Math.sin(rad(turn)); return [cx + x * c - y * k, cy + x * k + y * c]; };
  const fingers = [[-0.62, -12], [-0.21, -4], [0.21, 4], [0.62, 13]].map(([x, a], i) => { const L = [1.65, 1.9, 1.72, 1.3][i] * R, t = rad(a * spread), bx = x * R * (0.86 + 0.14 * spread), by = -0.78 * R; return { a: at(bx, by), b: at(bx + Math.sin(t) * L, by - Math.cos(t) * L), r: R * 0.215 }; });
  fingers.push({ a: at(-0.72 * R, 0.25 * R), b: at(-1.75 * R, -0.75 * R), r: R * 0.25 });
  const wrist = [at(0, 0.5 * R), at(0, 3.5 * R)], seg = (x, y, [ax, ay], [bx, by]) => { const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))); return Math.hypot(x - ax - t * dx, y - ay - t * dy); };
  const mm = R / 40, period = Math.max(2.2, mm * 0.5);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = (y * w + x) * 3, dx = x - cx, dy = y - cy;
    const inside = Math.hypot(dx, dy) < R * 1.02 || fingers.some((f) => seg(x, y, f.a, f.b) < f.r) || seg(x, y, wrist[0], wrist[1]) < R * 0.62;
    const shade = 1 + light * ((x / w - 0.5) * 0.7), grain = (rnd() - 0.5) * 5;
    let v = 0;
    if (inside) { v += Math.sin((Math.hypot(x - cx * 0.7, y - cy * 0.5) * 2 * Math.PI) / period) * 11; const crease = Math.abs(dy + 0.25 * R - dx * 0.12); if (crease < mm * 0.7 && Math.abs(dx) < R * 0.9) v -= 42; }
    for (let c = 0; c < 3; c++) px[p + c] = Math.max(0, Math.min(255, (inside ? skin[c] : ground[c]) * shade + v + grain));
  }
  return { px, w, h, R, tips: fingers.map((f) => ({ x: f.b[0], y: f.b[1], r: f.r })) };
}
export const toJpeg = (hand, quality = 88) => sharp(hand.px, { raw: { width: hand.w, height: hand.h, channels: 3 } }).jpeg({ quality }).toBuffer();
