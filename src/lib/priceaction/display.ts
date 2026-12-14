import type { PAObject } from "./types";

/**
 * Price Action Engine — display settings and visual theme (Price Action SRS §18.3, §18.5).
 *
 * These are about what to SHOW, never about how to detect (detection parameters live in config.ts).
 * The settings are saved per workspace; the colours are the centralised theme the spec asks for.
 */

/** Groups of objects the user can show or hide. */
export const LAYERS = [
  { id: "structure", name: "BOS & CHoCH", help: "Structure breaks (internal dashed, external solid)" },
  { id: "swings", name: "Swing labels", help: "HH / HL / LH / LL / EQH / EQL on confirmed swings" },
  { id: "liquidity", name: "Liquidity", help: "BSL / SSL / equal highs and lows, and sweeps" },
  { id: "fvg", name: "Fair value gaps", help: "Bullish and bearish FVGs and their mitigation" },
  { id: "orderblocks", name: "Order blocks", help: "Last opposing candle before a BOS displacement" },
  { id: "zones", name: "Supply & demand", help: "Bases followed by strong departures" },
  { id: "sr", name: "Support & resistance", help: "Levels from repeated swing reactions" },
  { id: "levels", name: "Previous period levels", help: "PDH/PDL/PDO/PDC, weekly and monthly" },
  { id: "opens", name: "Period opens", help: "Daily, weekly, monthly, yearly and NY midnight opens" },
  { id: "sessions", name: "Sessions", help: "Asian, London, New York ranges (charts of 1h or less)" },
  { id: "patterns", name: "Candlestick patterns", help: "Engulfing, hammer, stars, soldiers..." },
] as const;
export type LayerId = (typeof LAYERS)[number]["id"];

export type ScopeFilter = "both" | "external" | "internal";

export interface PriceActionSettings {
  enabled: boolean;
  layers: Record<LayerId, boolean>;
  /** Also draw finished objects (mitigated, swept, invalidated, completed). */
  showHistory: boolean;
  /** Which structure to show for BOS/CHoCH, swings and liquidity. */
  scope: ScopeFilter;
  /**
   * Draw at most this many of the newest LIVE objects per kind (FVGs, order blocks, zones, liquidity,
   * S/R); 0 = all. Display only: every object is still detected and kept.
   */
  maxLive: number;
}

export const MAX_LIVE_CHOICES = [3, 5, 10, 0] as const;

export const DEFAULT_SETTINGS: PriceActionSettings = {
  enabled: false,
  layers: { structure: true, swings: true, liquidity: true, fvg: true, orderblocks: true, zones: false, sr: false, levels: true, opens: false, sessions: false, patterns: false },
  showHistory: false,
  scope: "external",
  maxLive: 5,
};

export function sanitizeSettings(raw: unknown): PriceActionSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const layers = { ...DEFAULT_SETTINGS.layers };
  const rl = (r.layers && typeof r.layers === "object" ? r.layers : {}) as Record<string, unknown>;
  for (const l of LAYERS) if (typeof rl[l.id] === "boolean") layers[l.id] = rl[l.id] as boolean;
  return {
    enabled: r.enabled === true,
    layers,
    showHistory: r.showHistory === true,
    scope: r.scope === "internal" || r.scope === "external" || r.scope === "both" ? r.scope : DEFAULT_SETTINGS.scope,
    maxLive: (MAX_LIVE_CHOICES as readonly unknown[]).includes(r.maxLive) ? (r.maxLive as number) : DEFAULT_SETTINGS.maxLive,
  };
}

/** Which layer an object belongs to. */
export function layerOf(o: PAObject): LayerId | null {
  switch (o.kind) {
    case "bos":
    case "choch":
      return "structure";
    case "swing":
      return "swings";
    case "liquidity":
    case "sweep":
      return "liquidity";
    case "fvg":
      return "fvg";
    case "orderblock":
      return "orderblocks";
    case "zone":
      return "zones";
    case "sr":
      return "sr";
    case "level":
      return /^(DO|WO|MO|YO|NYMO)$/.test(o.type) ? "opens" : "levels";
    case "session":
    case "session-event":
      return "sessions";
    case "pattern":
      return "patterns";
    default:
      return null; // structure state objects are shown in the panel, not drawn
  }
}

/** Is an object finished (only drawn when "show history" is on)? */
export const isFinished = (o: PAObject) => ["mitigated", "swept", "broken", "invalidated", "completed", "archived"].includes(o.status);

/** Should this object be drawn with these settings? */
export function isShown(o: PAObject, s: PriceActionSettings): boolean {
  const layer = layerOf(o);
  if (!layer || !s.layers[layer]) return false;
  const scope = o.meta.scope;
  if (s.scope !== "both" && (scope === "internal" || scope === "external") && scope !== s.scope) return false;
  if (o.kind === "swing" && o.status === "candidate") return true;
  // Events (BOS, sweeps, patterns...) are history by nature: always shown when their layer is on.
  if (o.kind === "bos" || o.kind === "choch" || o.kind === "sweep" || o.kind === "pattern" || o.kind === "session-event" || o.kind === "swing") return true;
  if (o.kind === "session" && o.status === "completed") return true; // past sessions are the point of the layer
  if (o.kind === "level" && o.status === "completed") return s.showHistory;
  return s.showHistory || !isFinished(o);
}

/** Centralised colours (SRS §18.3). Initial defaults, not permanent restrictions. */
export const PA_THEME = {
  bullBos: "#22c55e",
  bearBos: "#ef4444",
  bullChoch: "#06b6d4",
  bearChoch: "#f97316",
  bullFvg: "#86efac",
  bearFvg: "#fca5a5",
  bullOb: "#16a34a",
  bearOb: "#dc2626",
  supply: "#dc2626",
  demand: "#16a34a",
  support: "#22c55e",
  resistance: "#ef4444",
  bsl: "#3b82f6",
  ssl: "#f97316",
  equal: "#a855f7",
  swing: "#94a3b8",
  level: "#eab308",
  open: "#a1a1aa",
  sessions: { asia: "#8b5cf6", london: "#3b82f6", newyork: "#f97316", overlap: "#ec4899" } as Record<string, string>,
  patternBull: "#22c55e",
  patternBear: "#ef4444",
  patternNeutral: "#94a3b8",
} as const;

/** Main colour of an object. */
export function colorOf(o: PAObject): string {
  const T = PA_THEME;
  const bull = o.direction === "bullish";
  switch (o.kind) {
    case "bos": return bull ? T.bullBos : T.bearBos;
    case "choch": return bull ? T.bullChoch : T.bearChoch;
    case "fvg": return bull ? T.bullFvg : T.bearFvg;
    case "orderblock": return bull ? T.bullOb : T.bearOb;
    case "zone": return bull ? T.demand : T.supply;
    case "sr": return o.meta.level === "support" ? T.support : T.resistance;
    case "liquidity": return o.type === "EQH" || o.type === "EQL" ? T.equal : o.meta.side === "buy" ? T.bsl : T.ssl;
    case "sweep": return o.direction === "bullish" ? T.ssl : T.bsl;
    case "level": return layerOf(o) === "opens" ? T.open : T.level;
    case "session": return T.sessions[o.type] ?? T.swing;
    case "session-event": return bull ? T.bullBos : T.bearBos;
    case "pattern": return bull ? T.patternBull : o.direction === "bearish" ? T.patternBear : T.patternNeutral;
    default: return T.swing;
  }
}

/** Short on-chart label. */
export function labelOf(o: PAObject): string {
  switch (o.kind) {
    case "bos": return "BOS";
    case "choch": return "CHoCH";
    case "fvg": return "FVG";
    case "orderblock": return o.direction === "bullish" ? "+OB" : "-OB";
    case "zone": return o.type;
    case "sr": return `${o.meta.level === "support" ? "S" : "R"}${Number(o.meta.swings) > 0 ? ` ×${o.meta.swings}` : " (flip)"}`;
    case "liquidity": return o.type;
    case "sweep": return "✕";
    case "session": return String(o.meta.name);
    case "session-event": return o.type.includes("sweep") ? "S✕" : "S↗";
    case "pattern": return PATTERN_SHORT[o.type] ?? o.type;
    default: return o.type;
  }
}

const PATTERN_SHORT: Record<string, string> = {
  Doji: "D", "Dragonfly Doji": "DD", "Gravestone Doji": "GD", Hammer: "H", "Inverted Hammer": "IH", "Hanging Man": "HM", "Shooting Star": "SS",
  "Bullish Marubozu": "M", "Bearish Marubozu": "M", "Spinning Top": "ST", "Bullish Engulfing": "BE", "Bearish Engulfing": "BE", "Bullish Harami": "Hr",
  "Bearish Harami": "Hr", "Piercing Line": "PL", "Dark Cloud Cover": "DC", "Tweezer Top": "TT", "Tweezer Bottom": "TB", "Morning Star": "MS",
  "Evening Star": "ES", "Three White Soldiers": "3W", "Three Black Crows": "3B", "Three Inside Up": "3IU", "Three Inside Down": "3ID",
  "Three Outside Up": "3OU", "Three Outside Down": "3OD",
};

/** Human status names (SRS terms: Fresh, Tested, Partially Mitigated...). */
export const STATUS_LABEL: Record<string, string> = {
  candidate: "Candidate",
  developing: "Developing",
  confirmed: "Confirmed",
  active: "Active / fresh",
  tested: "Tested",
  "partially-mitigated": "Partially mitigated",
  mitigated: "Fully mitigated",
  swept: "Swept",
  broken: "Broken",
  invalidated: "Invalidated",
  completed: "Completed",
  archived: "Archived",
};
