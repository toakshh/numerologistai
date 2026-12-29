// Finds a hand in a photo, and where its fingertips are. Plain arithmetic on a
// small copy of the picture: no library and no AI, a few milliseconds. The phone
// uses it to blur fingerprints before a photo leaves, and the server uses it
// again, because an app can be tampered with.

export const HAND_SIDE = 220; // longest side of the small copy

/**
 * data: pixels, `channels` bytes each. Returns null when no hand can be told
 * apart from the background, otherwise its palm and the spots to blur, all in
 * pixels of the picture given.
 */
export function findHand(data, w, h, channels = 4) {
  const n = w * h, Y = new Float32Array(n), U = new Float32Array(n), V = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += channels) {
    const r = data[p], g = data[p + 1], b = data[p + 2], y = 0.299 * r + 0.587 * g + 0.114 * b, s = 128 / (y + 24);
    Y[i] = y; U[i] = (r - y) * s; V[i] = (b - y) * s; // colour with the light divided out
  }
  // The palm fills the middle, so the middle says what this skin looks like in this light.
  const cx0 = w / 2, cy0 = h * 0.55, r0 = Math.min(w, h) * 0.13;
  let m = 0, u = 0, v = 0, y = 0;
  const each = (fn) => { for (let j = Math.max(0, Math.floor(cy0 - r0)); j < Math.min(h, cy0 + r0); j++) for (let i = Math.max(0, Math.floor(cx0 - r0)); i < Math.min(w, cx0 + r0); i++) if ((i - cx0) ** 2 + (j - cy0) ** 2 < r0 * r0) fn(j * w + i); };
  each((k) => { m++; u += U[k]; v += V[k]; y += Y[k]; }); u /= m; v /= m; y /= m;
  let uu = 6, vv = 6, uv = 0;
  each((k) => { const a = U[k] - u, b = V[k] - v; uu += (a * a) / m; vv += (b * b) / m; uv += (a * b) / m; });
  // The edges of the picture say what is behind it. Fingers may cross them, so take the middle value, which they can't sway.
  const rim = []; for (let i = 0; i < w; i++) rim.push(i, w + i); for (let j = 0; j < h * 0.72; j++) rim.push(j * w, j * w + 1, j * w + w - 1, j * w + w - 2);
  const mid = (F) => { const l = rim.map((k) => F[k]).sort((p, q) => p - q); return l[l.length >> 1]; }, bu = mid(U), bv = mid(V), by = mid(Y);
  let b0 = 0, bn = 0; for (const k of rim) { const d = Math.abs(U[k] - bu) + Math.abs(V[k] - bv); if (d < 30) { b0 += Math.abs(Y[k] - by); bn++; } }
  const dim = Math.max(9, (b0 / Math.max(1, bn)) * 1.6), det = uu * vv - uv * uv, skin = new Uint8Array(n);
  // Light changes more across a hand than colour does, so brightness counts for less.
  for (let k = 0; k < n; k++) {
    const a = U[k] - u, b = V[k] - v, colour = (vv * a * a - 2 * uv * a * b + uu * b * b) / det;
    if (!(colour < 14 || (a > 0 && b < 0 && colour < 60)) || Y[k] < y * 0.28 || U[k] < u * 0.42) continue;
    const mine = (a * a + b * b) / 30 + ((Y[k] - y) / Math.max(18, y * 0.22)) ** 2, back = ((U[k] - bu) ** 2 + (V[k] - bv) ** 2) / 30 + ((Y[k] - by) / dim) ** 2;
    if (mine < back + 0.5) skin[k] = 1;
  }
  const hand = largest(close(skin, w, h, 2), w, h, Math.round(cy0) * w + Math.round(cx0));
  if (!hand || hand.size < n * 0.1 || hand.size > n * 0.86) return null;
  const mask = fillHoles(hand.mask, w, h), far = distance(mask, w, h);
  let at = 0; for (let k = 0; k < n; k++) if (far[k] > far[at]) at = k;
  const R = far[at], cx = at % w, cy = Math.floor(at / w);
  if (R < Math.min(w, h) * 0.12) return null;
  // A hand crosses the edge of the picture at the wrist, and perhaps at a fingertip or two. Background that was mistaken for skin runs along it.
  let along = 0, around = 0;
  for (let i = 0; i < w; i++) { along += mask[i] + mask[n - w + i]; around += 2; } for (let j = 0; j < h; j++) { along += mask[j * w] + mask[j * w + w - 1]; around += 2; }
  if (along / around > 0.34) return null;

  // Fingers are the parts too thin to hold a disc that fits easily inside the palm.
  const core = new Uint8Array(n); for (let k = 0; k < n; k++) core[k] = far[k] > R * 0.46 ? 1 : 0;
  const reach = distance(core.map((x) => 1 - x), w, h), thin = new Uint8Array(n);
  for (let k = 0; k < n; k++) thin[k] = mask[k] && reach[k] > R * 0.52 ? 1 : 0;
  const cover = new Uint8Array(n), tips = [];
  for (const part of parts(thin, w, h)) {
    if (part.length < R * R * 0.09) continue;
    let tip = part[0], best = -1;
    for (const k of part) { const d = (k % w - cx) ** 2 + (Math.floor(k / w) - cy) ** 2; if (d > best) { best = d; tip = k; } }
    const tx = tip % w, ty = Math.floor(tip / w);
    if (Math.sqrt(best) < R * 1.35) continue;
    tips.push({ x: tx, y: ty });
    for (const k of part) if ((k % w - tx) ** 2 + (Math.floor(k / w) - ty) ** 2 < (R * 0.95) ** 2) cover[k] = 1;
  }
  // Fingers held together don't look thin, so anything far from the palm counts too, except towards the wrist.
  let wx = 0, wy = 0, edge = 0;
  for (let k = 0; k < n; k++) if (mask[k] && core[k]) { const i = k % w, j = Math.floor(k / w); if (i < 2 || j < 2 || i > w - 3 || j > h - 3) { wx += i - cx; wy += j - cy; edge++; } }
  const wl = Math.hypot(wx, wy) || 1;
  for (let k = 0; k < n; k++) if (mask[k]) {
    const i = k % w - cx, j = Math.floor(k / w) - cy, d = Math.hypot(i, j);
    if (d > R * 1.85 && !(edge && (i * wx + j * wy) / (d * wl) > 0.45)) cover[k] = 1;
  }
  // Ragged edges mean the outline is a guess. Better to ask for another photo than to miss a finger.
  let rough = 0; for (let k = w; k < n - w; k++) if (mask[k] && (!mask[k - 1] || !mask[k + 1] || !mask[k - w] || !mask[k + w])) rough++;
  if (rough / Math.sqrt(hand.size) > 13.5) return null;
  // Cover what was marked with overlapping discs. They are easy to draw anywhere.
  const step = Math.max(2, R * 0.3), seen = new Set(), spots = [];
  for (let k = 0; k < n; k++) if (cover[k]) { const gx = Math.floor(k % w / step), gy = Math.floor(Math.floor(k / w) / step), id = gy * 4096 + gx; if (!seen.has(id)) { seen.add(id); spots.push({ x: (gx + 0.5) * step, y: (gy + 0.5) * step, r: step * 1.15 }); } }
  // If light washes out the end of a finger, the outline stops short. Carry on past it.
  for (const t of tips) { const d = Math.hypot(t.x - cx, t.y - cy); for (const more of [0, 0.3, 0.6]) spots.push({ x: t.x + ((t.x - cx) / d) * R * more, y: t.y + ((t.y - cy) / d) * R * more, r: R * 0.38 }); }
  return { x: cx, y: cy, r: R, tips, spots, share: hand.size / n };
}

/** The same places, on a picture `s` times larger. */
export const scaleHand = (f, s) => f && { x: f.x * s, y: f.y * s, r: f.r * s, share: f.share, tips: f.tips.map((t) => ({ x: t.x * s, y: t.y * s })), spots: f.spots.map((t) => ({ x: t.x * s, y: t.y * s, r: t.r * s })) };

/** How far each marked pixel is from the nearest unmarked one. */
function distance(mask, w, h) {
  const d = new Float32Array(w * h), D = Math.SQRT2;
  for (let j = 0, k = 0; j < h; j++) for (let i = 0; i < w; i++, k++) d[k] = !mask[k] ? 0 : Math.min(i ? d[k - 1] + 1 : 1e4, j ? d[k - w] + 1 : 1e4, i && j ? d[k - w - 1] + D : 1e4, j && i < w - 1 ? d[k - w + 1] + D : 1e4);
  for (let j = h - 1, k = w * h - 1; j >= 0; j--) for (let i = w - 1; i >= 0; i--, k--) if (d[k]) d[k] = Math.min(d[k], i < w - 1 ? d[k + 1] + 1 : 1e4, j < h - 1 ? d[k + w] + 1 : 1e4, i < w - 1 && j < h - 1 ? d[k + w + 1] + D : 1e4, i && j < h - 1 ? d[k + w - 1] + D : 1e4);
  return d;
}
/** Every connected group of marked pixels. */
function parts(mask, w, h) {
  const seen = new Uint8Array(w * h), out = [];
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || seen[s]) continue;
    const list = [s]; seen[s] = 1;
    for (let q = 0; q < list.length; q++) { const k = list[q], i = k % w; for (const t of [i ? k - 1 : -1, i < w - 1 ? k + 1 : -1, k - w, k + w]) if (t >= 0 && t < mask.length && mask[t] && !seen[t]) { seen[t] = 1; list.push(t); } }
    out.push(list);
  }
  return out;
}
function largest(mask, w, h, prefer) {
  const all = parts(mask, w, h); if (!all.length) return null;
  const best = all.find((p) => p.includes(prefer)) ?? all.reduce((a, b) => (b.length > a.length ? b : a)), out = new Uint8Array(w * h);
  for (const k of best) out[k] = 1;
  return { mask: out, size: best.length };
}
function fillHoles(mask, w, h) {
  const out = mask.slice(), hole = mask.map((x) => 1 - x);
  for (const p of parts(hole, w, h)) if (!p.some((k) => { const i = k % w; return !i || i === w - 1 || k < w || k >= w * (h - 1); })) for (const k of p) out[k] = 1;
  return out;
}
/** Joins small gaps, such as a crease in deep shadow. */
function close(mask, w, h, r) {
  const away = distance(mask.map((x) => 1 - x), w, h), wide = away.map((d) => (d <= r ? 1 : 0)), back = distance(wide, w, h);
  return back.map((d) => (d > r ? 1 : 0));
}
