"use client";

import clsx from "clsx";
import { useEffect, useState } from "react";
import { MdClose, MdWarningAmber } from "react-icons/md";
import { DRAWING_LIMIT, DRAWING_WARN_AT } from "@/lib/drawing/sanitize";
import { useAppSelector } from "@/store/hooks";

/**
 * Drawing limit warning (performance safeguard, see lib/drawing/sanitize.ts).
 *
 *   - From DRAWING_WARN_AT drawings: an amber note with the count, which can be dismissed.
 *   - At DRAWING_LIMIT: a red note saying new drawings, pastes and duplicates are blocked.
 *   - When an action was just refused: the red note comes back (even if dismissed) so it's clear
 *     why nothing appeared.
 * Nothing is ever deleted automatically; the user decides what to remove (Drawings panel).
 */
const fmt = (n: number) => n.toLocaleString("en-US");
const SHOW_REFUSAL_MS = 8000;

export default function DrawingLimitNotice() {
  const count = useAppSelector((s) => s.drawings.order.length);
  const hitAt = useAppSelector((s) => s.drawings.limitHitAt);
  // What the user dismissed: the warning level, and the refusal (by its timestamp).
  const [hidden, setHidden] = useState<{ level: "warn" | "limit" | null; hit: number | null }>({ level: null, hit: null });
  // A refusal is shown for a few seconds, then this marks it as expired.
  const [expiredHit, setExpiredHit] = useState<number | null>(null);
  useEffect(() => {
    if (hitAt === null) return;
    const t = setTimeout(() => setExpiredHit(hitAt), SHOW_REFUSAL_MS);
    return () => clearTimeout(t);
  }, [hitAt]);

  const recentRefusal = hitAt !== null && hitAt !== expiredHit && hitAt !== hidden.hit;
  const level = count >= DRAWING_LIMIT ? "limit" : count >= DRAWING_WARN_AT ? "warn" : null;
  if (!recentRefusal && (!level || hidden.level === level)) return null;
  const atLimit = level === "limit" || recentRefusal;

  return (
    <div
      role={recentRefusal ? "alert" : "status"}
      className={clsx(
        "absolute left-1/2 top-2 z-30 flex w-[min(34rem,calc(100%-1rem))] -translate-x-1/2 items-start gap-2 rounded-md border px-3 py-2 text-xs shadow-lg",
        atLimit ? "border-down/50 bg-raised text-fg" : "border-amber-500/50 bg-raised text-fg",
      )}
    >
      <MdWarningAmber size={18} className={clsx("mt-px shrink-0", atLimit ? "text-down" : "text-amber-400")} aria-hidden />
      <p className="min-w-0 flex-1">
        {recentRefusal ? (
          <>
            <b>Not added.</b> This workspace has {fmt(count)} drawings and the limit is {fmt(DRAWING_LIMIT)}. Remove drawings you no longer need in the
            Drawings panel, or start a new workspace.
          </>
        ) : level === "limit" ? (
          <>
            <b>Drawing limit reached</b> ({fmt(DRAWING_LIMIT)} per workspace). New drawings, pastes and duplicates are blocked until you remove some in the Drawings
            panel. Nothing is deleted automatically.
          </>
        ) : (
          <>
            <b>{fmt(count)} of {fmt(DRAWING_LIMIT)} drawings</b> in this workspace. The limit keeps the chart fast; consider removing drawings you no longer need.
          </>
        )}
      </p>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => setHidden({ level, hit: hitAt })}
        className="-mr-1 -mt-0.5 rounded p-1 text-muted hover:bg-hover hover:text-fg"
      >
        <MdClose size={14} />
      </button>
    </div>
  );
}
