/**
 * Colour helpers and the shared palette (Drawing Tools Spec §3).
 *
 * Colours are stored as "#rrggbb" plus a SEPARATE opacity (0..1), so a rectangle can have a
 * solid red border and a transparent red fill (§3.4). Pure TypeScript, no React.
 */

export interface Rgb { r: number; g: number; b: number }
export interface Hsl { h: number; s: number; l: number }
export interface Hsv { h: number; s: number; v: number }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const to2 = (n: number) => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, "0");

const HEX6 = /^#[0-9a-f]{6}$/i;
export const isHex = (v: unknown): v is string => typeof v === "string" && HEX6.test(v);

/** "#abc" / "#aabbcc" / "aabbcc" (with or without #) to lowercase "#rrggbb", or null. */
export function normalizeHex(input: string): string | null {
  let s = input.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{3}$/.test(s)) s = [...s].map((c) => c + c).join("");
  return /^[0-9a-f]{6}$/.test(s) ? `#${s}` : null;
}

export function hexToRgb(hex: string): Rgb {
  const h = normalizeHex(hex) ?? "#000000";
  return { r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) };
}

export const rgbToHex = ({ r, g, b }: Rgb): string => `#${to2(r)}${to2(g)}${to2(b)}`;

export function rgbToHsl({ r, g, b }: Rgb): Hsl {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l: l * 100 };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === rn) h = ((gn - bn) / d) % 6;
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: (h * 60 + 360) % 360, s: s * 100, l: l * 100 };
}

export function hslToRgb({ h, s, l }: Hsl): Rgb {
  const sn = clamp(s, 0, 100) / 100, ln = clamp(l, 0, 100) / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const [r1, g1, b1] = hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x];
  const m = ln - c / 2;
  return { r: (r1 + m) * 255, g: (g1 + m) * 255, b: (b1 + m) * 255 };
}

export function rgbToHsv({ r, g, b }: Rgb): Hsv {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
  }
  return { h: (h * 60 + 360) % 360, s: max === 0 ? 0 : (d / max) * 100, v: max * 100 };
}

export function hsvToRgb({ h, s, v }: Hsv): Rgb {
  const sn = clamp(s, 0, 100) / 100, vn = clamp(v, 0, 100) / 100;
  const c = vn * sn;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const [r1, g1, b1] = hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x];
  const m = vn - c;
  return { r: (r1 + m) * 255, g: (g1 + m) * 255, b: (b1 + m) * 255 };
}

export const hexToHsl = (hex: string): Hsl => rgbToHsl(hexToRgb(hex));
export const hslToHex = (hsl: Hsl): string => rgbToHex(hslToRgb(hsl));

/** CSS colour for canvas: "#rrggbb" + opacity -> "rgba(r, g, b, a)". */
export function rgba(hex: string, opacity = 1): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${Math.round(clamp(opacity, 0, 1) * 1000) / 1000})`;
}

/** Black or white, whichever is readable on top of this colour (for labels on filled badges). */
export function contrastText(hex: string): string {
  const { r, g, b } = hexToRgb(hex);
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? "#111827" : "#ffffff";
}

/** Sanitise an opacity that came from storage or user input. */
export const clampOpacity = (v: unknown, fallback = 1): number =>
  typeof v === "number" && Number.isFinite(v) ? clamp(v, 0, 1) : fallback;

/**
 * Parse free text from the colour picker: "#f00", "ff0000", "rgb(255, 0, 0)", "255, 0, 0",
 * "hsl(0, 100%, 50%)", "rgba(255,0,0,0.5)". Returns hex and, if given, opacity.
 */
export function parseColorText(input: string): { hex: string; opacity?: number } | null {
  const text = input.trim();
  const hex = normalizeHex(text);
  if (hex) return { hex };
  const eight = /^#?([0-9a-f]{6})([0-9a-f]{2})$/i.exec(text);
  if (eight) return { hex: `#${eight[1].toLowerCase()}`, opacity: parseInt(eight[2], 16) / 255 };
  const m = /^(rgba?|hsla?)?\s*\(?\s*(-?[\d.]+)\s*[, ]\s*(-?[\d.]+)%?\s*[, ]\s*(-?[\d.]+)%?\s*(?:[,/]\s*([\d.]+%?))?\s*\)?$/i.exec(text);
  if (!m) return null;
  const [, fn, a, b, c, alpha] = m;
  const nums = [a, b, c].map(Number);
  if (nums.some((n) => !Number.isFinite(n))) return null;
  const opacity = alpha === undefined ? undefined : alpha.endsWith("%") ? Number.parseFloat(alpha) / 100 : Number(alpha);
  const out = fn?.toLowerCase().startsWith("hsl")
    ? hslToHex({ h: nums[0], s: nums[1], l: nums[2] })
    : rgbToHex({ r: clamp(nums[0], 0, 255), g: clamp(nums[1], 0, 255), b: clamp(nums[2], 0, 255) });
  return { hex: out, opacity: opacity === undefined ? undefined : clampOpacity(opacity) };
}

/** Predefined palette (Drawing Tools Spec §3.2). */
export const BASIC_COLORS: { name: string; hex: string }[] = [
  { name: "Black", hex: "#000000" },
  { name: "White", hex: "#ffffff" },
  { name: "Red", hex: "#f23645" },
  { name: "Green", hex: "#089981" },
  { name: "Blue", hex: "#2962ff" },
  { name: "Yellow", hex: "#fdd835" },
  { name: "Orange", hex: "#ff9800" },
  { name: "Purple", hex: "#9c27b0" },
  { name: "Pink", hex: "#e91e63" },
  { name: "Brown", hex: "#795548" },
  { name: "Grey", hex: "#787b86" },
];

export const EXTENDED_COLORS: { name: string; hex: string }[] = [
  { name: "Light red", hex: "#faa1a4" },
  { name: "Dark red", hex: "#b22833" },
  { name: "Light green", hex: "#acd5c1" },
  { name: "Dark green", hex: "#056656" },
  { name: "Light blue", hex: "#9db2fd" },
  { name: "Dark blue", hex: "#1848cc" },
  { name: "Light orange", hex: "#ffcc80" },
  { name: "Dark orange", hex: "#e65100" },
  { name: "Light purple", hex: "#ce93d8" },
  { name: "Dark purple", hex: "#6a1b9a" },
  { name: "Cyan", hex: "#00bcd4" },
  { name: "Magenta", hex: "#ff00ff" },
  { name: "Teal", hex: "#26a69a" },
  { name: "Gold", hex: "#ffd700" },
  { name: "Silver", hex: "#c0c0c0" },
];

/** Most-recent-first list with no duplicates and a size cap (recent colours, §3.2). */
export function pushRecent(list: readonly string[], hex: string, max = 12): string[] {
  const h = normalizeHex(hex);
  if (!h) return [...list];
  return [h, ...list.filter((c) => c !== h)].slice(0, max);
}
