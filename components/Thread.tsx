"use client";

import { useMotionValueEvent, useReducedMotion, useSpring } from "motion/react";
import { useEffect, useLayoutEffect, useRef } from "react";

/** One line along the row that loops around whichever item is chosen. */
export function Thread({ count, index, line, loop, className }: { count: number; index: number; line: number; loop: { rx: number; ry: number }; className?: string }) {
  const svg = useRef<SVGSVGElement>(null);
  const path = useRef<SVGPathElement>(null);
  const width = useRef(0);
  const still = useReducedMotion();
  const x = useSpring(index, { stiffness: 260, damping: 30, mass: 0.9 });

  const paint = (at: number) => {
    const w = width.current;
    if (!w || !path.current) return;
    const cx = ((at + 0.5) / count) * w, { rx, ry } = loop, y = line, mid = y + ry, k = 0.56;
    path.current.setAttribute("d", `M-40 ${y}L${cx - rx * 1.9} ${y}C${cx - rx * 0.4} ${y} ${cx + rx} ${y + ry * 0.1} ${cx + rx} ${mid}C${cx + rx} ${mid + ry * k} ${cx + rx * k} ${mid + ry} ${cx} ${mid + ry}C${cx - rx * k} ${mid + ry} ${cx - rx} ${mid + ry * k} ${cx - rx} ${mid}C${cx - rx} ${y + ry * 0.1} ${cx + rx * 0.4} ${y} ${cx + rx * 1.9} ${y}L${w + 40} ${y}`);
  };
  useMotionValueEvent(x, "change", paint);
  useEffect(() => { if (still) { x.jump(index); paint(index); } else x.set(index); }, [index, still]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const el = svg.current!;
    const measure = () => { width.current = el.clientWidth; paint(x.get()); };
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => seen.disconnect();
  }, [count]); // eslint-disable-line react-hooks/exhaustive-deps

  return <svg ref={svg} className={`thread ${className ?? ""}`} aria-hidden><path ref={path} /></svg>;
}
