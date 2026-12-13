// Make sure the built-in indicators are registered before anything is sanitised.
import "../calculations";
import { createLogger } from "../core/debug";
import { getIndicator } from "../core/registry";
import type { IndicatorDefinition, Params } from "../core/types";
import { defaultParams, sanitizeParams } from "./params";
import { defaultStyles, sanitizeStyles, type IndicatorStyles } from "./styles";

/**
 * Indicator Engine — management model (SRS §4, §7, §16).
 *
 * What a workspace stores about indicators. No maths here (SRS §25: the management layer must not
 * contain formulas); this is the shape the Redux slice, persistence and the renderer agree on.
 */

const log = createLogger("indicators:config");

/** The main price pane. Every other pane has a generated id. */
export const MAIN_PANE = "main";

/** One indicator on the chart (SRS §4: every addition is an independent instance). */
export interface IndicatorInstance {
  id: string;
  /** Registry id, e.g. "ema". Kept as-is even if this version doesn't know it (shown as unavailable). */
  type: string;
  /** User's own display name; null = automatic ("EMA 20 close"). */
  name: string | null;
  params: Params;
  styles: IndicatorStyles;
  visible: boolean;
  /** Locked indicators can't be edited, moved or removed (SRS §8 Lock). */
  locked: boolean;
  /** MAIN_PANE or the id of an IndicatorPane. */
  paneId: string;
  createdAt: number;
  updatedAt: number;
}

/** A separate pane under the price chart (SRS §7.3). */
export interface IndicatorPane {
  id: string;
  /** Relative height (stretch factor). The main pane has `mainSize`. */
  size: number;
  /** Collapsed panes shrink to a thin header strip. */
  collapsed: boolean;
  /** Hidden panes take no space at all (shown again from the Indicators panel). */
  visible: boolean;
}

/** Everything about indicators that a workspace saves (SRS §16.1). */
export interface IndicatorsData {
  byId: Record<string, IndicatorInstance>;
  /** Display order (legend and panel order within each pane). */
  order: string[];
  /** Separate panes, top to bottom. Empty panes are removed automatically. */
  panes: IndicatorPane[];
  /** Relative height of the main price pane. */
  mainSize: number;
}

export const DEFAULT_MAIN_SIZE = 3;
export const DEFAULT_PANE_SIZE = 1;

export const EMPTY_INDICATORS: IndicatorsData = { byId: {}, order: [], panes: [], mainSize: DEFAULT_MAIN_SIZE };

export function newInstance(def: IndicatorDefinition, id: string, paneId: string, at = Date.now()): IndicatorInstance {
  return { id, type: def.id, name: null, params: defaultParams(def), styles: defaultStyles(def), visible: true, locked: false, paneId, createdAt: at, updatedAt: at };
}

/**
 * Can this indicator be shown in that pane?
 *   - main pane: only if the indicator allows overlay placement
 *   - a separate pane: if it allows pane placement and every indicator already there is in the same
 *     scale group (so RSI and Stochastic can share a 0–100 pane, but MACD gets its own)
 */
export function canPlaceIn(data: IndicatorsData, inst: IndicatorInstance, paneId: string): boolean {
  const def = getIndicator(inst.type);
  if (!def) return false;
  if (paneId === MAIN_PANE) return def.placement.allowed.includes("overlay");
  if (!def.placement.allowed.includes("pane")) return false;
  if (!data.panes.some((p) => p.id === paneId)) return false;
  return data.order.every((id) => {
    const other = data.byId[id];
    if (!other || other.id === inst.id || other.paneId !== paneId) return true;
    return getIndicator(other.type)?.scaleGroup === def.scaleGroup;
  });
}

/* ------------------------------------------------------------------------------------------------
 * Sanitising stored data (SRS §16.3 validate, handle unavailable types gracefully)
 * --------------------------------------------------------------------------------------------- */

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const ts = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Date.now());
const size = (v: unknown, d: number) => (typeof v === "number" && v > 0.01 && v < 100 ? v : d);

/** Upper bound so a corrupted save can't create a million series. Not a product limit (SRS §17-9). */
export const MAX_INDICATORS = 500;

/**
 * Validate a workspace's indicators. Unknown indicator types are KEPT with their raw params and
 * styles so a newer save opened in an older build doesn't lose them; they're shown as unavailable.
 * Instances pointing at a missing pane are moved to a new pane; empty panes are removed.
 */
export function sanitizeIndicators(raw: unknown): IndicatorsData {
  const r = obj(raw);
  const byIdRaw = obj(r.byId);
  const order = (Array.isArray(r.order) ? r.order : Object.keys(byIdRaw)).filter((id): id is string => typeof id === "string" && !!byIdRaw[id]);
  const panes: IndicatorPane[] = [];
  const paneIds = new Set<string>();
  for (const p of Array.isArray(r.panes) ? r.panes : []) {
    const o = obj(p);
    if (typeof o.id !== "string" || o.id === MAIN_PANE || paneIds.has(o.id)) continue;
    paneIds.add(o.id);
    panes.push({ id: o.id, size: size(o.size, DEFAULT_PANE_SIZE), collapsed: o.collapsed === true, visible: o.visible !== false });
  }

  const byId: Record<string, IndicatorInstance> = {};
  const kept: string[] = [];
  for (const id of [...new Set(order)].slice(0, MAX_INDICATORS)) {
    const o = obj(byIdRaw[id]);
    if (typeof o.type !== "string") continue;
    const def = getIndicator(o.type);
    let paneId = typeof o.paneId === "string" ? o.paneId : MAIN_PANE;
    if (paneId !== MAIN_PANE && !paneIds.has(paneId)) {
      // The pane is gone: give the indicator its own pane again.
      paneId = `pane-${id}`;
      paneIds.add(paneId);
      panes.push({ id: paneId, size: DEFAULT_PANE_SIZE, collapsed: false, visible: true });
    }
    let params = obj(o.params) as Params;
    let styles = o.styles as IndicatorStyles;
    if (def) {
      const clean = sanitizeParams(def, o.params);
      if (clean.repaired.length) log.warn(`${id} (${def.id}): replaced invalid saved params ${clean.repaired.join(", ")} with defaults`);
      params = clean.params;
      styles = sanitizeStyles(def, o.styles);
      // An overlay-only indicator saved in a pane (or the reverse) goes back to its default place.
      if (paneId === MAIN_PANE && !def.placement.allowed.includes("overlay")) {
        paneId = `pane-${id}`;
        panes.push({ id: paneId, size: DEFAULT_PANE_SIZE, collapsed: false, visible: true });
        paneIds.add(paneId);
      } else if (paneId !== MAIN_PANE && !def.placement.allowed.includes("pane")) paneId = MAIN_PANE;
    } else {
      log.warn(`${id}: indicator type "${o.type}" is not available in this version; keeping it unchanged`);
    }
    byId[id] = {
      id,
      type: o.type,
      name: typeof o.name === "string" && o.name.trim() ? o.name.slice(0, 60) : null,
      params,
      styles,
      visible: o.visible !== false,
      locked: o.locked === true,
      paneId,
      createdAt: ts(o.createdAt),
      updatedAt: ts(o.updatedAt),
    };
    kept.push(id);
  }
  const used = new Set(kept.map((id) => byId[id].paneId));
  return { byId, order: kept, panes: panes.filter((p) => used.has(p.id)), mainSize: size(r.mainSize, DEFAULT_MAIN_SIZE) };
}
