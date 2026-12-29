// Reads the details a camera writes into a photo: when, where and with what it
// was taken. Only the few listed here, and only so they can be shown to the
// person and kept with their palm reading, as the consent text says.

export type Details = { takenAt?: string; make?: string; model?: string; software?: string; lens?: string; lat?: number; lon?: number; altitude?: number; iso?: number; exposure?: number; aperture?: number; focal?: number; width?: number; height?: number };
const SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];

export function readDetails(file: ArrayBuffer): Details {
  try { return parse(new DataView(file)); } catch { return {}; }
}
function parse(v: DataView): Details {
  if (v.getUint16(0) !== 0xffd8) return {};
  let at = 2;
  while (at + 4 < v.byteLength && v.getUint8(at) === 0xff) {
    const mark = v.getUint8(at + 1), length = v.getUint16(at + 2);
    if (mark === 0xe1 && v.getUint32(at + 4) === 0x45786966) return tiff(new DataView(v.buffer, at + 10, length - 8)); // "Exif"
    if (mark === 0xda) break;
    at += 2 + length;
  }
  return {};
}
function tiff(v: DataView): Details {
  const le = v.getUint16(0) === 0x4949;
  type Tags = Map<number, string | number[]>;
  const read = (start: number): Tags => {
    const out: Tags = new Map(), n = Math.min(v.getUint16(start, le), 100);
    for (let i = 0; i < n; i++) {
      const e = start + 2 + i * 12, tag = v.getUint16(e, le), type = v.getUint16(e + 2, le), count = v.getUint32(e + 4, le), bytes = (SIZE[type] ?? 0) * count;
      if (!bytes || bytes > 400) continue;
      const p = bytes > 4 ? v.getUint32(e + 8, le) : e + 8;
      if (p + bytes > v.byteLength) continue;
      if (type === 2) { let s = ""; for (let k = 0; k < count; k++) { const c = v.getUint8(p + k); if (!c) break; s += String.fromCharCode(c); } out.set(tag, s.trim()); }
      else out.set(tag, Array.from({ length: count }, (_, k) => type === 3 ? v.getUint16(p + k * 2, le) : type === 4 ? v.getUint32(p + k * 4, le) : type === 9 ? v.getInt32(p + k * 4, le) : type === 5 ? v.getUint32(p + k * 8, le) / (v.getUint32(p + k * 8 + 4, le) || 1) : type === 10 ? v.getInt32(p + k * 8, le) / (v.getInt32(p + k * 8 + 4, le) || 1) : v.getUint8(p + k)));
    }
    return out;
  };
  const main = read(v.getUint32(4, le)), link = (t: Tags, tag: number) => { const x = t.get(tag); return Array.isArray(x) ? read(x[0]) : new Map() as Tags; };
  const exif = link(main, 0x8769), gps = link(main, 0x8825);
  const word = (t: Tags, tag: number) => { const x = t.get(tag); return typeof x === "string" ? x.replace(/[^\p{L}\p{N} .,:+/()_-]/gu, "").slice(0, 60) || undefined : undefined; };
  const num = (t: Tags, tag: number) => { const x = t.get(tag); return Array.isArray(x) && Number.isFinite(x[0]) ? x[0] : undefined; };
  const place = (tag: number, ref: number, minus: string) => { const x = gps.get(tag); if (!Array.isArray(x) || x.length < 3) return undefined; const d = x[0] + x[1] / 60 + x[2] / 3600; return !d ? undefined : Math.round((gps.get(ref) === minus ? -d : d) * 1e6) / 1e6; };
  const when = /^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d:\d\d)/.exec(word(exif, 0x9003) ?? word(main, 0x0132) ?? "");
  const all: Details = {
    takenAt: when ? `${when[1]}-${when[2]}-${when[3]}T${when[4]}` : undefined, make: word(main, 0x010f), model: word(main, 0x0110), software: word(main, 0x0131), lens: word(exif, 0xa434),
    lat: place(2, 1, "S"), lon: place(4, 3, "W"), altitude: num(gps, 6), iso: num(exif, 0x8827), exposure: num(exif, 0x829a), aperture: num(exif, 0x829d), focal: num(exif, 0x920a),
  };
  return Object.fromEntries(Object.entries(all).filter(([, x]) => x !== undefined)) as Details;
}
