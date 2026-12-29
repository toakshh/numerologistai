"use client";

import { useReducedMotion } from "motion/react";
import { memo, useEffect, useMemo, useRef } from "react";
import { kolam } from "@/lib/kolam";

type Props = {
  digits: readonly number[]; n?: number; stroke?: number;
  /** Milliseconds to draw the line. 0 shows it finished. */
  draw?: number; delay?: number;
  /** A point of light keeps travelling the finished line. */
  live?: boolean; dots?: boolean; className?: string; label?: string; onDone?: () => void;
};

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** A kolam drawn the way a hand draws it: dots first, then one line around them. */
export const Kolam = memo(function Kolam({ digits, n = 5, stroke = 0.17, draw = 0, delay = 0, live = false, dots = true, className, label, onDone }: Props) {
  const key = digits.join("");
  const art = useMemo(() => kolam(digits, n), [key, n]); // eslint-disable-line react-hooks/exhaustive-deps
  const lines = useRef<(SVGPathElement | null)[]>([]);
  const hand = useRef<SVGCircleElement>(null);
  const done = useRef(onDone);
  done.current = onDone;
  const still = useReducedMotion();

  useEffect(() => {
    if (!draw || still) { done.current?.(); return; }
    const paths = lines.current.filter(Boolean) as SVGPathElement[];
    const lengths = paths.map((p) => p.getTotalLength());
    const total = lengths.reduce((a, b) => a + b, 0);
    let frame = 0, start = 0;
    const show = (progress: number) => {
      let left = progress * total;
      paths.forEach((p, i) => {
        const part = Math.max(0, Math.min(1, left / lengths[i]));
        p.style.strokeDasharray = part >= 1 ? "none" : `${part} 1`;
        p.style.visibility = part > 0 ? "visible" : "hidden";
        if (part > 0 && part < 1 && hand.current) {
          const at = p.getPointAtLength(part * lengths[i]);
          hand.current.setAttribute("cx", String(at.x)); hand.current.setAttribute("cy", String(at.y));
        }
        left -= lengths[i];
      });
      if (hand.current) hand.current.style.opacity = progress > 0 && progress < 1 ? "1" : "0";
    };
    show(0);
    const tick = (now: number) => {
      start ||= now + delay;
      const t = Math.max(0, Math.min(1, (now - start) / draw));
      show(ease(t));
      if (t < 1) frame = requestAnimationFrame(tick); else done.current?.();
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [art, draw, delay, still]);

  const pad = 0.35;
  return (
    <svg className={`kolam ${className ?? ""}`} viewBox={`${-pad} ${-pad} ${art.size + pad * 2} ${art.size + pad * 2}`} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {dots && art.dots.map(([x, y]) => <circle key={`${x},${y}`} className="kolam-dot" cx={x} cy={y} r={stroke * 0.85} style={draw && !still ? { animationDelay: `${delay * 0.2 + (x + y) * 22}ms` } : { animation: "none" }} />)}
      {art.paths.map((d, i) => <path key={d} ref={(el) => { lines.current[i] = el; }} className="kolam-line" d={d} pathLength={1} strokeWidth={stroke} style={draw && !still ? { visibility: "hidden" } : undefined} />)}
      {live && !still && <path className="kolam-light" d={art.paths[0]} pathLength={1} strokeWidth={stroke * 1.15} style={{ animationDelay: `${draw + delay}ms` }} />}
      {draw > 0 && !still && <circle ref={hand} className="kolam-hand" r={stroke * 1.5} style={{ opacity: 0 }} />}
    </svg>
  );
});
