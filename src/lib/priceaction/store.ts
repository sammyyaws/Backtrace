import type { PAKind, PAObject, PAStatus } from "./types";

/**
 * Price Action Engine — Layer 2: detection data management (Price Action SRS §2.1, §2.3, §17.4).
 *
 * The single place detections live. Detectors add objects and change their status only through this
 * module (and lifecycle.ts); the renderer, panel, inspector and a future backtester only read from it.
 *
 * It is PLAIN DATA (records and arrays), so the engine can copy it with structuredClone for
 * checkpoints, replay and the developing-candle preview.
 *
 * Indexes kept for speed (SRS §20-3):
 *   - `byKind`: ids per kind in creation order, so queries don't scan everything;
 *   - `live`: ids per kind that can still change (not mitigated / swept / invalidated...), so each new
 *     candle only checks objects that can react to it.
 * Objects are never deleted: finished ones stay as history for replay and backtesting (SRS §17.4).
 */

export interface StoreData {
  objects: Record<string, PAObject>;
  byKind: Partial<Record<PAKind, string[]>>;
  live: Partial<Record<PAKind, string[]>>;
  /** Order of creation (also the order events are reported in). */
  order: string[];
}

export const emptyStore = (): StoreData => ({ objects: {}, byKind: {}, live: {}, order: [] });

/** Statuses after which an object no longer reacts to price. */
export const FINAL: ReadonlySet<PAStatus> = new Set<PAStatus>(["mitigated", "swept", "broken", "invalidated", "completed", "archived"]);

/**
 * Is this status final for this kind? Order blocks and supply/demand zones stay live after full
 * mitigation, because a later CLOSE beyond them still invalidates them (SRS §10.7).
 */
export const isFinal = (kind: PAKind, status: PAStatus): boolean => {
  // Events and markers never change after they are confirmed: nothing to track.
  if (kind === "swing" || kind === "bos" || kind === "choch" || kind === "sweep" || kind === "pattern" || kind === "session-event") return true;
  return kind === "orderblock" || kind === "zone" ? status === "invalidated" : FINAL.has(status);
};

/** Add an object. Adding an id that already exists is ignored (duplicate prevention, SRS §6.4-9). */
export function addObject(store: StoreData, obj: PAObject): boolean {
  if (store.objects[obj.id]) return false;
  store.objects[obj.id] = obj;
  (store.byKind[obj.kind] ??= []).push(obj.id);
  if (!isFinal(obj.kind, obj.status)) (store.live[obj.kind] ??= []).push(obj.id);
  store.order.push(obj.id);
  return true;
}

/** Objects of a kind that can still change. */
export function liveObjects(store: StoreData, kind: PAKind): PAObject[] {
  return (store.live[kind] ?? []).map((id) => store.objects[id]);
}

/** Drop an id from the live index (called by lifecycle.ts when an object reaches a final status). */
export function retire(store: StoreData, obj: PAObject): void {
  const list = store.live[obj.kind];
  if (!list) return;
  const i = list.indexOf(obj.id);
  if (i >= 0) list.splice(i, 1);
}

export interface Query {
  kinds?: PAKind[];
  /** Only objects confirmed at or before this bar index (what was known at that time: replay/backtest). */
  confirmedBy?: number;
  statuses?: PAStatus[];
  direction?: "bullish" | "bearish" | "neutral";
}

/** Read objects (SRS §22.4: the structured interface for renderer, alerts and backtesting). */
export function query(store: StoreData, q: Query = {}): PAObject[] {
  const ids = q.kinds ? q.kinds.flatMap((k) => store.byKind[k] ?? []) : store.order;
  const out: PAObject[] = [];
  for (const id of ids) {
    const o = store.objects[id];
    if (q.confirmedBy !== undefined && o.confirmedIndex > q.confirmedBy) continue;
    if (q.statuses && !q.statuses.includes(o.status)) continue;
    if (q.direction && o.direction !== q.direction) continue;
    out.push(o);
  }
  return q.kinds && q.kinds.length > 1 ? out.sort((a, b) => a.confirmedIndex - b.confirmedIndex || a.createdIndex - b.createdIndex) : out;
}

/** Count objects per kind (panel, diagnostics). */
export function counts(store: StoreData): Record<string, { total: number; live: number }> {
  const out: Record<string, { total: number; live: number }> = {};
  for (const [kind, ids] of Object.entries(store.byKind)) out[kind] = { total: ids!.length, live: store.live[kind as PAKind]?.length ?? 0 };
  return out;
}
