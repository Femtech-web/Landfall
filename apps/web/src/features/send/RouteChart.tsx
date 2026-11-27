import { motion, useReducedMotion } from "motion/react";
import { useMemo } from "react";

import styles from "./RouteChart.module.css";
import { STAGES, type Stage, type StageKey } from "./stages";

const PATH = { from: [64, 168], c1: [210, 30], c2: [420, 230], to: [576, 72] } as const;
const D = `M${PATH.from} C${PATH.c1} ${PATH.c2} ${PATH.to}`;
const POSITIONS: Record<StageKey, number> = { signed: 0, locked: 0.16, filled: 0.56, claimed: 0.8, settled: 1 };
/** Label offset and anchor per waypoint, placed clear of the route. */
const LABELS: Record<StageKey, { dx: number; dy: number; anchor: "start" | "middle" | "end" }> = {
  signed: { dx: 12, dy: 22, anchor: "start" },
  locked: { dx: 0, dy: -16, anchor: "middle" },
  filled: { dx: 0, dy: 26, anchor: "middle" },
  claimed: { dx: 0, dy: -16, anchor: "middle" },
  settled: { dx: -14, dy: -12, anchor: "end" },
};

function bezier(t: number): [number, number] {
  const u = 1 - t;
  const p = (i: 0 | 1) => u ** 3 * PATH.from[i] + 3 * u * u * t * PATH.c1[i] + 3 * u * t * t * PATH.c2[i] + t ** 3 * PATH.to[i];
  return [p(0), p(1)];
}

/** Points at given fractions of the curve's arc length, so markers sit exactly where the drawn line reaches. */
function atArcLength(fractions: number[]): [number, number][] {
  const samples = 400;
  const points = Array.from({ length: samples + 1 }, (_, i) => bezier(i / samples));
  const lengths = [0];
  for (let i = 1; i <= samples; i++) {
    const [x0, y0] = points[i - 1]!;
    const [x1, y1] = points[i]!;
    lengths.push(lengths[i - 1]! + Math.hypot(x1 - x0, y1 - y0));
  }
  const total = lengths[samples]!;
  return fractions.map((f) => points[Math.max(0, lengths.findIndex((l) => l >= f * total))]!);
}

export function RouteChart({ reached, active, tone = "underway", compact, from = "Base", to = "QIE", stages = STAGES }: { reached: Set<StageKey>; active: StageKey | null; tone?: "underway" | "landed" | "unwinding"; compact?: boolean; from?: string; to?: string; stages?: Stage[] }) {
  const reduce = useReducedMotion();
  const points = useMemo(() => atArcLength(stages.map((s) => POSITIONS[s.key])), []);
  const furthest = stages.reduce((acc, s, i) => (reached.has(s.key) ? i : acc), -1);
  const progress = furthest < 0 ? 0 : POSITIONS[stages[furthest]!.key];
  const head = points[Math.max(0, furthest)]!;

  return (
    <svg className={`${styles.chart} ${styles[tone]} ${compact ? styles.compact : ""}`} viewBox="0 0 640 240" role="img" aria-label={`Route from ${from} to ${to}, ${furthest + 1} of ${stages.length} stages reached`}>
      <defs>
        <pattern id="soundings" width="22" height="22" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="0.9" className={styles.sounding} />
        </pattern>
      </defs>
      <rect width="640" height="240" fill="url(#soundings)" />
      <g className={styles.coast}>
        <path d="M0 196c22-6 34-24 30-46s12-40 8-62S20 40 0 30" />
        <path d="M0 214c34-8 52-30 48-58s16-46 10-70S30 26 0 12" />
        <path d="M640 20c-24 10-40 30-30 52s-6 44 4 64 26 46 26 70" />
        <path d="M640 4c-36 12-56 38-46 66s-10 52 2 74 30 50 44 78" />
      </g>
      <text x="22" y="226" className={styles.port}>{from.toUpperCase()}</text>
      <text x="618" y="226" textAnchor="end" className={styles.port}>{to.toUpperCase()}</text>

      <path d={D} className={styles.track} />
      <motion.path
        d={D}
        pathLength={1}
        className={styles.progress}
        initial={false}
        animate={{ pathLength: progress }}
        transition={{ duration: reduce ? 0 : 1.1, ease: [0.65, 0, 0.35, 1] }}
      />

      {stages.map((stage, i) => {
        const [x, y] = points[i]!;
        const done = reached.has(stage.key);
        const current = active === stage.key;
        const label = LABELS[stage.key];
        return (
          <g key={stage.key} className={`${styles.waypoint} ${done ? styles.done : ""} ${current ? styles.current : ""}`}>
            {current && !reduce && <circle cx={x} cy={y} r="9" className={styles.pulse} />}
            <circle cx={x} cy={y} r={stage.key === "settled" ? 7 : 5.5} className={styles.marker} />
            {!compact && (
              <text x={x + label.dx} y={y + label.dy} textAnchor={label.anchor} className={styles.label}>
                {stage.label}
              </text>
            )}
          </g>
        );
      })}

      {furthest >= 0 && tone !== "landed" && (
        <motion.g initial={false} animate={{ x: head[0], y: head[1] }} transition={{ duration: reduce ? 0 : 1.1, ease: [0.65, 0, 0.35, 1] }}>
          <path d="M-5 -14 L-5 -26 L5 -22 L-5 -18" className={styles.flag} />
        </motion.g>
      )}
    </svg>
  );
}
