// Draws a sikku kolam: dots on a grid, and a line that loops around all of them.
//
// Between every two neighbouring dots the line does one of three things: it
// crosses itself, it turns to keep the dots apart, or it turns to hold them
// together. Choosing those turns from a person's digits, with quarter-turn
// symmetry, gives each person their own figure. We keep trying until the whole
// figure is one unbroken line, which is how the finest kolams are drawn.

export type Kolam = { size: number; loops: number; paths: string[]; dots: [number, number][] };

const CROSS = 0, APART = 1, HOLD = 2;

function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (digits: readonly number[], salt: number) => digits.reduce((h, d) => Math.imul(h ^ (d + 1), 16777619), 2166136261 ^ (salt * 7919));

/** The points between neighbouring dots, grouped by quarter-turn symmetry. */
function orbits(n: number) {
  const size = 2 * n, seen = new Set<string>(), out: string[][] = [];
  for (let y = 1; y < size; y++) for (let x = 1; x < size; x++) {
    if ((x + y) % 2 === 0 || seen.has(`${x},${y}`)) continue;
    const orbit: string[] = [];
    let [a, b] = [x, y];
    do { orbit.push(`${a},${b}`); seen.add(`${a},${b}`); [a, b] = [size - b, a]; } while (a !== x || b !== y);
    out.push(orbit);
  }
  return out;
}

type Turn = "x" | "|" | "-";
type Step = { x: number; y: number; dx: number; dy: number; turn: Turn };

function trace(n: number, state: Map<string, number>): Step[][] {
  const size = 2 * n, used = new Set<string>(), loops: Step[][] = [];
  const turnAt = (x: number, y: number): Turn => {
    if (x === 0 || x === size) return "|";
    if (y === 0 || y === size) return "-";
    const s = state.get(`${x},${y}`) ?? CROSS;
    if (s === CROSS) return "x";
    return (x % 2 === 0) === (s === APART) ? "|" : "-";
  };
  const edge = (x: number, y: number, dx: number, dy: number) => (dx > 0 ? `${x},${y},${dy}` : `${x - 1},${y + dy},${-dy}`);
  for (let y = 0; y <= size; y++) for (let x = 0; x < size; x++) {
    if ((x + y) % 2 === 0) continue;
    for (const d of [1, -1]) {
      if (y + d < 0 || y + d > size || used.has(edge(x, y, 1, d))) continue;
      const loop: Step[] = [];
      let [cx, cy, dx, dy] = [x, y, 1, d];
      do {
        used.add(edge(cx, cy, dx, dy));
        cx += dx; cy += dy;
        const turn = turnAt(cx, cy);
        if (turn === "|") dx = -dx; else if (turn === "-") dy = -dy;
        loop.push({ x: cx, y: cy, dx, dy, turn });
      } while (!used.has(edge(cx, cy, dx, dy)));
      loops.push(loop);
    }
  }
  return loops;
}

const CURVE = 0.5523; // makes a quarter circle around a dot
const tangent = ({ dx, dy, turn }: Step): [number, number] => (turn === "|" ? [0, dy] : turn === "-" ? [dx, 0] : [dx * Math.SQRT1_2, dy * Math.SQRT1_2]);
const f = (v: number) => +v.toFixed(3);

function toPath(loop: Step[]) {
  const last = loop[loop.length - 1];
  let d = `M${last.x} ${last.y}`;
  loop.forEach((p, i) => {
    const q = loop[(i + loop.length - 1) % loop.length];
    const [ax, ay] = tangent(q), [bx, by] = tangent(p);
    d += `C${f(q.x + ax * CURVE)} ${f(q.y + ay * CURVE)} ${f(p.x - bx * CURVE)} ${f(p.y - by * CURVE)} ${p.x} ${p.y}`;
  });
  return `${d}Z`;
}

const cache = new Map<string, Kolam>();

export function kolam(digits: readonly number[], n = 5): Kolam {
  const key = `${n}:${digits.join("")}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const groups = orbits(n);
  let best: { loops: Step[][]; score: number } | null = null;
  for (let salt = 0; salt < 600; salt++) {
    const rnd = random(hash(digits, salt));
    const state = new Map<string, number>();
    let crossings = 0, points = 0;
    for (const g of groups) {
      const r = rnd();
      const s = r < 0.6 ? CROSS : r < 0.82 ? APART : HOLD;
      points += g.length;
      if (s === CROSS) crossings += g.length;
      for (const p of g) state.set(p, s);
    }
    const share = crossings / points;
    if (share < 0.45 || share > 0.8) continue;
    const loops = trace(n, state);
    if (!best || loops.length < best.score) best = { loops, score: loops.length };
    if (loops.length === 1) break;
  }
  const loops = best!.loops;
  const dots: [number, number][] = [];
  for (let y = 1; y < 2 * n; y += 2) for (let x = 1; x < 2 * n; x += 2) dots.push([x, y]);
  const out = { size: 2 * n, loops: loops.length, paths: loops.sort((a, b) => b.length - a.length).map(toPath), dots };
  if (cache.size > 200) cache.clear();
  cache.set(key, out);
  return out;
}

/** The digits that make someone's kolam theirs. */
export const personDigits = (p: { dob: string; fullName: string }) => [...p.dob.replace(/\D/g, "")].map(Number).concat([...p.fullName.toUpperCase().replace(/[^A-Z]/g, "")].map((c) => ((c.charCodeAt(0) - 65) % 9) + 1));
