// Gets a palm photo ready on the phone: turned the right way up, made smaller,
// checked for light and sharpness, and with the fingertips blurred, so no
// fingerprint leaves the phone. The server checks and does all of it again.

import { HAND_SIDE, PHOTO_KINDS, disguised, findHand, kindOf, scaleHand } from "@engine";
import { readDetails, type Details } from "./exif";
import { m, t } from "./i18n";

const LONGEST = 1280, SHORTEST = 480, MOST_BYTES = 850_000;
export type Photo = { url: string; data: string; details: Details };
export class PhotoError extends Error { constructor(message: string) { super(t(message)); } }

/** How bright a picture is, and how much fine detail it has. Read from a small grey copy. */
function measure(from: CanvasImageSource, w: number, h: number) {
  const s = 360 / Math.max(w, h), W = Math.round(w * s), H = Math.round(h * s), c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d", { willReadFrequently: true })!; g.drawImage(from, 0, 0, W, H);
  const px = g.getImageData(0, 0, W, H).data, grey = new Float32Array(W * H);
  let light = 0;
  for (let i = 0; i < grey.length; i++) { grey[i] = px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11; light += grey[i]; }
  let sum = 0, square = 0, n = 0;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x, e = 4 * grey[i] - grey[i - 1] - grey[i + 1] - grey[i - W] - grey[i + W]; sum += e; square += e * e; n++; }
  return { light: light / grey.length, detail: square / n - (sum / n) ** 2 };
}

/** Blurs every fingertip. False when no hand can be made out. */
function hideFingertips(c: HTMLCanvasElement) {
  const s = HAND_SIDE / Math.max(c.width, c.height), small = document.createElement("canvas"), g = c.getContext("2d")!;
  small.width = Math.round(c.width * s); small.height = Math.round(c.height * s);
  const sg = small.getContext("2d", { willReadFrequently: true })!; sg.imageSmoothingQuality = "high"; sg.drawImage(c, 0, 0, small.width, small.height);
  const hand = scaleHand(findHand(sg.getImageData(0, 0, small.width, small.height).data, small.width, small.height), 1 / s);
  if (!hand || !hand.spots.length) return false;
  // Shrunk to a few dozen dots and stretched back: nothing as fine as a fingerprint survives.
  const tiny = document.createElement("canvas"), k = 9 / hand.r;
  tiny.width = Math.max(8, Math.round(c.width * k)); tiny.height = Math.max(8, Math.round(c.height * k));
  const tg = tiny.getContext("2d")!; tg.imageSmoothingQuality = "high"; tg.drawImage(small, 0, 0, tiny.width, tiny.height);
  g.save(); g.beginPath();
  for (const p of hand.spots) { g.moveTo(p.x + p.r, p.y); g.arc(p.x, p.y, p.r, 0, Math.PI * 2); }
  g.clip(); g.imageSmoothingQuality = "high"; g.drawImage(tiny, 0, 0, c.width, c.height); g.restore();
  return true;
}

export async function preparePhoto(file: File): Promise<Photo> {
  // The type label comes from the name, so the bytes are asked instead.
  const kind = kindOf(new Uint8Array(await file.slice(0, 512).arrayBuffer()));
  if (file.size > 30_000_000 || !PHOTO_KINDS.includes(kind) || disguised(file.name)) throw new PhotoError(m("Please choose a photo."));
  const picture = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => { throw new PhotoError(m("That photo couldn't be opened. Try taking a new one.")); });
  try {
    const { width: w, height: h } = picture;
    if (Math.min(w, h) < SHORTEST) throw new PhotoError(m("That photo is too small to see the lines."));
    const { light, detail } = measure(picture, w, h);
    if (light < 45) throw new PhotoError(m("It's too dark to see the lines. Try near a window."));
    if (light > 238) throw new PhotoError(m("It's too bright to see the lines. Turn the flash off."));
    if (detail < 12) throw new PhotoError(m("It's a little blurred. Hold still and try again."));
    const s = Math.min(1, LONGEST / Math.max(w, h)), c = document.createElement("canvas");
    c.width = Math.round(w * s); c.height = Math.round(h * s);
    const g = c.getContext("2d", { willReadFrequently: true })!; g.imageSmoothingQuality = "high"; g.drawImage(picture, 0, 0, c.width, c.height);
    if (!hideFingertips(c)) throw new PhotoError(m("We couldn't make out your hand. Hold it in front of something plain, with all of it in the picture."));
    // toDataURL, not toBlob: toBlob waits for an idle moment, which took four seconds on a real phone.
    let url = "";
    for (const q of [0.86, 0.72, 0.55]) { url = c.toDataURL("image/jpeg", q); if (url.length * 0.75 < MOST_BYTES) break; }
    if (url.length * 0.75 >= MOST_BYTES) throw new PhotoError(m("That photo couldn't be opened. Try taking a new one."));
    return { url, data: url.slice(url.indexOf(",") + 1), details: { ...readDetails(await file.slice(0, 200_000).arrayBuffer()), width: w, height: h } };
  } finally { picture.close(); }
}
