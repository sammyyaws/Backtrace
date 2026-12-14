import { isFinal, retire, type StoreData } from "./store";
import type { PABar, PAKind, PAObject, PAStatus } from "./types";

/**
 * Price Action Engine — Layer 3: event lifecycle (Price Action SRS §17.3).
 *
 * Every status change goes through `setStatus`, which:
 *   - only allows moves listed in ALLOWED (an FVG can go unmitigated → partially → fully mitigated,
 *     never back), so detector bugs show up as logged refusals instead of silently corrupt history;
 *   - records the change with the candle that caused it (`history`), so the inspector can show
 *     exactly when and why an object changed;
 *   - sets `endIndex`/`endTime` when the object stops being relevant, so the renderer knows where to
 *     stop drawing it;
 *   - removes finished objects from the store's live index.
 */

/** Allowed status moves per kind. Anything not listed is refused. */
const ALLOWED: Partial<Record<PAKind, Partial<Record<PAStatus, PAStatus[]>>>> = {
  liquidity: { active: ["swept", "broken"] },
  fvg: { active: ["partially-mitigated", "mitigated"], "partially-mitigated": ["mitigated"] },
  orderblock: {
    active: ["tested", "partially-mitigated", "mitigated", "invalidated"],
    tested: ["partially-mitigated", "mitigated", "invalidated"],
    "partially-mitigated": ["mitigated", "invalidated"],
    mitigated: ["invalidated"],
  },
  zone: {
    active: ["tested", "partially-mitigated", "mitigated", "invalidated"],
    tested: ["partially-mitigated", "mitigated", "invalidated"],
    "partially-mitigated": ["mitigated", "invalidated"],
    mitigated: ["invalidated"],
  },
  sr: { active: ["broken"] },
  structure: { active: ["archived"] },
  level: { active: ["completed"] },
  session: { active: ["completed"] },
};

/** Statuses at which the object stops being drawn into the future. */
const ENDS: ReadonlySet<PAStatus> = new Set<PAStatus>(["mitigated", "swept", "broken", "invalidated", "completed", "archived"]);

export interface Refusal {
  id: string;
  from: PAStatus;
  to: PAStatus;
  at: number;
}

/**
 * Move an object to a new status at a candle. Returns false (and records the refusal for
 * diagnostics) if the move isn't allowed. Moving to the current status is a no-op.
 */
export function setStatus(store: StoreData, obj: PAObject, to: PAStatus, bar: PABar, refusals?: Refusal[]): boolean {
  if (obj.status === to) return true;
  const allowed = ALLOWED[obj.kind]?.[obj.status];
  if (!allowed?.includes(to)) {
    refusals?.push({ id: obj.id, from: obj.status, to, at: bar.index });
    return false;
  }
  obj.status = to;
  obj.history.push({ status: to, index: bar.index, time: bar.time });
  // The first ending status decides where drawing stops (a mitigated order block that is later
  // invalidated still stops at its mitigation).
  if (ENDS.has(to) && obj.endIndex === undefined) {
    obj.endIndex = bar.index;
    obj.endTime = bar.time;
  }
  if (isFinal(obj.kind, to)) retire(store, obj);
  return true;
}

/** A new object's history starts with its confirming candle. */
export const initialHistory = (status: PAStatus, bar: PABar) => [{ status, index: bar.index, time: bar.time }];
