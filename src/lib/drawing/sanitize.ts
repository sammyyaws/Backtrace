import { getTool } from "./registry";
import { sanitizeStyle } from "./style";
import type { Anchor, Drawing } from "./types";

/**
 * Validation of stored drawings (workspace snapshots, imports, clipboard). Anything malformed is
 * repaired or dropped, so corrupt data can never crash the chart (Spec §7.5).
 * Drawings whose tool is unknown (e.g. saved by a newer version) are KEPT untouched so they are not lost,
 * but they render nothing.
 */

/**
 * PERFORMANCE SAFEGUARD (SRS §10.2 "unlimited drawings subject to documented performance
 * safeguards"): one workspace holds at most DRAWING_LIMIT drawings across all its symbols. Every
 * drawing is hit-tested and checked for visibility on each frame, and saved with the workspace, so
 * a cap keeps the chart responsive and saves fast. The app warns from DRAWING_WARN_AT, and at the
 * limit it REFUSES new drawings, pastes and duplicates with a clear message. It never deletes any.
 */
export const DRAWING_LIMIT = 5000;
export const DRAWING_WARN_AT = 4500;
/**
 * Loading never silently drops drawings at DRAWING_LIMIT (a workspace may legitimately be at the
 * limit). This much higher ceiling only protects against corrupted data, and is logged if hit.
 */
const MAX_STORED = 100_000;
/** @deprecated use DRAWING_LIMIT */
export const MAX_DRAWINGS = DRAWING_LIMIT;
const MAX_ANCHORS = 2000;

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function sanitizeAnchors(raw: unknown): Anchor[] | null {
  if (!Array.isArray(raw)) return null;
  const out: Anchor[] = [];
  for (const a of raw.slice(0, MAX_ANCHORS)) {
    if (!a || typeof a !== "object") return null;
    const { time, price } = a as Record<string, unknown>;
    if (!isNum(time) || !isNum(price)) return null;
    out.push({ time, price });
  }
  return out.length > 0 ? out : null;
}

export function sanitizeDrawing(raw: unknown): Drawing | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id || typeof r.tool !== "string" || typeof r.instrumentId !== "string") return null;
  const anchors = sanitizeAnchors(r.anchors);
  if (!anchors) return null;
  const tool = getTool(r.tool);
  const now = Date.now();
  return {
    id: r.id,
    tool: r.tool,
    name: typeof r.name === "string" ? r.name.slice(0, 100) : tool?.name ?? r.tool,
    instrumentId: r.instrumentId,
    anchors,
    style: sanitizeStyle(r.style, sanitizeStyle(tool?.defaultStyle)),
    props: tool ? (tool.sanitizeProps(r.props) as Record<string, unknown>) : (r.props && typeof r.props === "object" ? (r.props as Record<string, unknown>) : {}),
    visible: typeof r.visible === "boolean" ? r.visible : true,
    locked: typeof r.locked === "boolean" ? r.locked : false,
    groupId: typeof r.groupId === "string" ? r.groupId : undefined,
    createdAt: isNum(r.createdAt) ? r.createdAt : now,
    updatedAt: isNum(r.updatedAt) ? r.updatedAt : now,
  };
}

export interface DrawingsData {
  byId: Record<string, Drawing>;
  /** Back-to-front drawing order. */
  order: string[];
}

export const EMPTY_DRAWINGS: DrawingsData = { byId: {}, order: [] };

export function sanitizeDrawings(raw: unknown): DrawingsData {
  if (!raw || typeof raw !== "object") return EMPTY_DRAWINGS;
  const r = raw as Record<string, unknown>;
  const byId: Record<string, Drawing> = {};
  const order: string[] = [];
  const list = Array.isArray(r.order) ? r.order : [];
  const source = r.byId && typeof r.byId === "object" ? (r.byId as Record<string, unknown>) : {};
  const ids = [...list.filter((x): x is string => typeof x === "string"), ...Object.keys(source)];
  for (const id of ids) {
    if (byId[id]) continue;
    if (order.length >= MAX_STORED) {
      console.warn(`[drawings] more than ${MAX_STORED} drawings in saved data; the rest were not loaded (data looks corrupted)`);
      break;
    }
    const d = sanitizeDrawing(source[id]);
    if (d && d.id === id) {
      byId[id] = d;
      order.push(id);
    }
  }
  return { byId, order };
}
