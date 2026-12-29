// What a file really is, read from its first bytes. A name or a type label can
// say anything, so neither is believed. Shared by the app, the console and the
// server, and it needs nothing else.

const at = (b, i, ...want) => want.every((v, k) => b[i + k] === v);
const text = (b, from, to) => String.fromCharCode(...b.subarray(from, to));

/** "jpeg", "png", "webp", "heic", "avif", and things that aren't photos: "gif", "tiff", "bmp", "svg", "web page", "script", "program", "archive", "pdf" or "unknown". */
export function kindOf(b) {
  if (at(b, 0, 0xff, 0xd8, 0xff)) return "jpeg";
  if (at(b, 0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "png";
  if (text(b, 0, 4) === "RIFF" && text(b, 8, 12) === "WEBP") return "webp";
  if (text(b, 4, 8) === "ftyp") return /^avi[fs]/.test(text(b, 8, 12)) ? "avif" : /^(hei[cfmsx]|hev|mif1|msf1)/.test(text(b, 8, 12)) ? "heic" : "unknown";
  if (text(b, 0, 4) === "GIF8") return "gif";
  if (at(b, 0, 0x49, 0x49, 0x2a, 0) || at(b, 0, 0x4d, 0x4d, 0, 0x2a)) return "tiff";
  if (at(b, 0, 0x4d, 0x5a) || at(b, 0, 0x7f, 0x45, 0x4c, 0x46) || at(b, 0, 0xca, 0xfe, 0xba, 0xbe) || at(b, 0, 0xcf, 0xfa, 0xed, 0xfe)) return "program";
  if (at(b, 0, 0x50, 0x4b) || at(b, 0, 0x1f, 0x8b) || text(b, 0, 4) === "Rar!" || at(b, 0, 0x37, 0x7a, 0xbc, 0xaf)) return "archive";
  if (text(b, 0, 5) === "%PDF-") return "pdf";
  if (text(b, 0, 2) === "BM") return "bmp";
  const start = text(b, 0, 400).replace(/^(\u00ef\u00bb\u00bf|[\s\u0000])+/, "").toLowerCase();
  if (/^#!|^<\?(php|=)|^<%/.test(start)) return "script";
  if (/<svg[\s>]/.test(start)) return "svg";
  if (/^<(!doctype|html|script|head|body|iframe|\?xml)/.test(start)) return "web page";
  return "unknown";
}
export const PHOTO_KINDS = ["jpeg", "png", "webp", "heic", "avif"];

const RUNS = /^(php\d?|phtml|phar|aspx?|jspx?|cgi|pl|py|rb|sh|bash|ps1|bat|cmd|exe|dll|scr|msi|jar|apk|vbs|m?js|x?html?|svg|xml|lnk|reg|iso|zip|rar|7z)$/;
/**
 * Names made to fool someone: "photo.php.jpg", "photo.jpg.exe", or hidden
 * characters that turn "gpj.exe" around. The name never reaches the server, so
 * this only warns the person choosing the file.
 */
export function disguised(name) {
  const s = String(name ?? "");
  if (/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]|%00/.test(s)) return true;
  return s.toLowerCase().split(".").slice(1).some((p) => RUNS.test(p.trim()));
}
