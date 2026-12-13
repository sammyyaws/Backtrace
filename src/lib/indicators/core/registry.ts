import type { IndicatorCategory, IndicatorDefinition } from "./types";

/**
 * Indicator Engine — central registry (SRS §11).
 *
 * Indicators register themselves here; nothing else in the engine knows about specific indicators.
 * Adding an indicator = write its definition and register it (calculations/index.ts does this for
 * the built-ins). No change to the calculator, the store or the renderer is needed (SRS §11, §21).
 */

const byId = new Map<string, IndicatorDefinition>();
const order: IndicatorDefinition[] = [];

/** Register an indicator. Duplicate ids are a programming error and throw immediately. */
export function registerIndicator<S>(def: IndicatorDefinition<S>): IndicatorDefinition<S> {
  if (byId.has(def.id)) throw new Error(`Indicator id "${def.id}" is registered twice`);
  validateDefinition(def as IndicatorDefinition);
  byId.set(def.id, def as IndicatorDefinition);
  order.push(def as IndicatorDefinition);
  return def;
}

/** Look up an indicator by type id. Undefined for unknown ids (e.g. from a newer saved workspace). */
export const getIndicator = (id: string): IndicatorDefinition | undefined => byId.get(id);

/** All registered indicators, in registration order. */
export const listIndicators = (): readonly IndicatorDefinition[] => order;

export const CATEGORIES: { id: IndicatorCategory; name: string }[] = [
  { id: "trend", name: "Trend" },
  { id: "momentum", name: "Momentum" },
  { id: "volatility", name: "Volatility" },
  { id: "volume", name: "Volume" },
  { id: "pivots", name: "Support & Resistance" },
  { id: "statistical", name: "Statistical" },
];

/** Indicators listed under a category (including ones that are "also in" it). */
export const indicatorsIn = (cat: IndicatorCategory): IndicatorDefinition[] =>
  order.filter((d) => d.category === cat || d.alsoIn?.includes(cat));

/**
 * Search by partial name, short name, id or keyword (SRS §3). Every word typed must match
 * somewhere, so "mov av" finds Moving Average and "bb" finds Bollinger Bands.
 */
export function searchIndicators(query: string): IndicatorDefinition[] {
  const q = query.toLowerCase().trim();
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...order];
  const matches = order.filter((d) => {
    const hay = [d.name, d.shortName, d.id, ...(d.keywords ?? [])].join(" ").toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  // Best matches first: exact name or short name, then names starting with the query, then the rest.
  const rank = (d: IndicatorDefinition) => {
    const name = d.name.toLowerCase(), short = d.shortName.toLowerCase();
    if (name === q || short === q || d.id === q) return 0;
    if (name.startsWith(q) || short.startsWith(q)) return 1;
    if (name.includes(q)) return 2;
    return 3;
  };
  return matches.map((d, i) => ({ d, r: rank(d), i })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.d);
}

/**
 * Catch mistakes in a definition at registration time (in dev and in tests), rather than as a
 * confusing failure later in the renderer.
 */
function validateDefinition(def: IndicatorDefinition): void {
  const problem = (msg: string) => { throw new Error(`Indicator "${def.id}": ${msg}`); };
  if (!def.outputs.length) problem("has no outputs");
  const keys = new Set<string>();
  for (const o of def.outputs) {
    if (keys.has(o.key)) problem(`output key "${o.key}" is used twice`);
    keys.add(o.key);
  }
  const params = new Set<string>();
  for (const p of def.params) {
    if (params.has(p.key)) problem(`param key "${p.key}" is used twice`);
    params.add(p.key);
  }
  const levels = new Set((def.levels ?? []).map((l) => l.key));
  for (const f of def.fills ?? []) {
    for (const side of [f.upper, f.lower]) {
      if (typeof side === "string" ? !keys.has(side) : !levels.has(side.level)) problem(`fill "${f.key}" refers to an unknown output or level`);
    }
  }
  if (!def.placement.allowed.includes(def.placement.default)) problem("default placement is not in allowed placements");
  if (def.compareParam && !def.params.some((p) => p.key === def.compareParam && p.type === "instrument")) problem("compareParam must name an instrument param");
}
