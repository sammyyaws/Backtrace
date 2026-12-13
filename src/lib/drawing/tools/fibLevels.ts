import type { FibLevel } from "../types";

/**
 * Default Fibonacci levels (Drawing Tools Spec §2.5). Each level has its own colour,
 * visibility and optional line settings, and users can add, remove and edit levels.
 */
const lvl = (value: number, color: string): FibLevel => ({ value, color, visible: true });

export const DEFAULT_FIB_LEVELS: FibLevel[] = [
  lvl(0, "#787b86"),
  lvl(0.236, "#f23645"),
  lvl(0.382, "#ff9800"),
  lvl(0.5, "#4caf50"),
  lvl(0.618, "#089981"),
  lvl(0.786, "#00bcd4"),
  lvl(1, "#787b86"),
  lvl(1.272, "#2962ff"),
  lvl(1.618, "#9c27b0"),
];

/** Fibonacci numbers used by time-zone style tools. */
export const FIB_SEQUENCE_LEVELS: FibLevel[] = [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89].map((v) => lvl(v, "#2962ff"));

export const visibleLevels = (levels: FibLevel[]) => levels.filter((l) => l.visible);

/** "0.618" style text for a level value. */
export const levelText = (v: number) => (Number.isInteger(v) ? v.toFixed(0) : String(Math.round(v * 1000) / 1000));
