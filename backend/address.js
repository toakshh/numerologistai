// Who is really asking? Hosts put one or more proxies in front of the server,
// and each adds an address to X-Forwarded-For. Taking the wrong one makes every
// visitor look the same, and then one attacker gets everybody blocked.
//
// Read from the server's side outwards: skip the host's own private addresses,
// then at most one Cloudflare address (Render has Cloudflare in front of it).
// What comes next is the visitor. Anything further out was written by the
// visitor, so it is never believed.

import net from "node:net";

const list = (type, rows) => { const b = new net.BlockList(); for (const r of rows.split(" ")) { const [a, bits] = r.split("/"); b.addSubnet(a, Number(bits), type(a)); } return b; };
const family = (a) => (a.includes(":") ? "ipv6" : "ipv4");
const PRIVATE = list(family, "10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 127.0.0.0/8 169.254.0.0/16 100.64.0.0/10 ::1/128 fc00::/7 fe80::/10");
// www.cloudflare.com/ips, December 2026. These rarely change.
const CLOUDFLARE = list(family, "173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18 108.162.192.0/18 190.93.240.0/20 188.114.96.0/20 197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 104.24.0.0/14 172.64.0.0/13 131.0.72.0/22 2400:cb00::/32 2606:4700::/32 2803:f800::/32 2405:b500::/32 2405:8100::/32 2a06:98c0::/29 2c0f:f248::/32");

const plain = (a) => { const s = String(a ?? "").trim().replace(/^::ffff:(?=\d+\.)/i, ""); return net.isIP(s) ? s : null; };
const inside = (l, a) => l.check(a, family(a));

export function visitor(socket, forwarded) {
  const near = plain(socket);
  // Reached directly from the internet: whatever the header says, it proves nothing.
  if (!near || !inside(PRIVATE, near)) return near ?? "unknown";
  let last = near, cloudflare = 0;
  for (const raw of String(forwarded ?? "").slice(-1000).split(",").reverse()) {
    const a = plain(raw);
    if (!a) break; // not an address, so not written by a proxy
    last = a;
    if (inside(PRIVATE, a) || (inside(CLOUDFLARE, a) && cloudflare++ < 1)) continue;
    break;
  }
  return last;
}
