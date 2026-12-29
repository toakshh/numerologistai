"use client";

import { useMemo } from "react";
import { LO_SHU } from "@engine";
import { kolam } from "@/lib/kolam";

const CELLS = LO_SHU.flatMap((row, r) => row.map((n, c) => ({ n, x: c * 2 + 1, y: r * 2 + 1 })));

/** Nine dots in the Lo Shu order. Each letter or digit someone types lands on its dot. */
export function NineDots({ counts, progress, struck }: { counts: Record<number, number>; progress: number; struck?: { n: number; key: number } }) {
  const line = useMemo(() => kolam([4, 9, 2], 3).paths[0], []);
  return (
    <svg className="nine" viewBox="-0.4 -0.4 6.8 6.8" aria-hidden>
      <path className="nine-line" d={line} pathLength={1} style={{ strokeDashoffset: 1 - progress, opacity: progress > 0 ? 1 : 0 }} />
      {CELLS.map(({ n, x, y }) => {
        const c = counts[n] ?? 0;
        return (
          <g key={n} transform={`translate(${x} ${y})`} className={c ? "nine-on" : ""}>
            {struck?.n === n && <circle key={struck.key} className="nine-strike" r={0.42} />}
            <circle className="nine-dot" r={0.46} style={{ transform: `scale(${c ? 0.74 + Math.min(c, 5) * 0.05 : 0.26})` }} />
            {c > 0 && <text dy="0.03">{n}</text>}
          </g>
        );
      })}
    </svg>
  );
}
