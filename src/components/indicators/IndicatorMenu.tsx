"use client";

import clsx from "clsx";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { MdArrowDownward, MdArrowUpward, MdContentCopy, MdDeleteOutline, MdOpenInNew, MdRestartAlt, MdSettings, MdVerticalSplit } from "react-icons/md";
import { PiLockSimple, PiLockSimpleOpen } from "react-icons/pi";
import { MAIN_PANE, canPlaceIn, getIndicator, indicatorLabel } from "@/lib/indicators";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  duplicateIndicator,
  moveIndicator,
  removeIndicator,
  reorderIndicator,
  resetIndicator,
  setIndicatorLocked,
} from "@/store/slices/indicatorsSlice";
import { setIndicatorDialog } from "@/store/slices/uiSlice";

/**
 * Actions for one indicator (Indicator SRS §8): settings, duplicate, reorder, move to another pane,
 * lock, reset, remove. Used by the chart legends and the Indicators panel so both behave the same.
 * Rendered in a fixed popover next to the button that opened it (a bottom sheet on phones).
 */
export default function IndicatorMenu({ id, anchor, onClose }: { id: string; anchor: HTMLElement; onClose: () => void }) {
  const dispatch = useAppDispatch();
  const state = useAppSelector((s) => s.indicators);
  const inst = state.byId[id];
  const def = inst && getIndicator(inst.type);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const r = anchor.getBoundingClientRect();
    const w = 240, h = ref.current?.offsetHeight ?? 320;
    setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)), top: r.bottom + h + 8 > window.innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4 });
  }, [anchor]);

  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node) && !anchor.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [anchor, onClose]);

  if (!inst) return null;
  const locked = inst.locked;
  const run = (action: () => void) => () => {
    action();
    onClose();
  };
  const samePane = state.order.filter((o) => state.byId[o]?.paneId === inst.paneId);
  const at = samePane.indexOf(id);
  // Panes this indicator could move into (compatible scale), shown by their first indicator's name.
  const targets = [
    ...(inst.paneId !== MAIN_PANE && canPlaceIn(state, inst, MAIN_PANE) ? [{ id: MAIN_PANE, label: "Main chart" }] : []),
    ...state.panes
      .filter((p) => p.id !== inst.paneId && canPlaceIn(state, inst, p.id))
      .map((p) => {
        const first = state.order.map((o) => state.byId[o]).find((o) => o?.paneId === p.id);
        const fd = first && getIndicator(first.type);
        return { id: p.id, label: `Pane with ${first?.name ?? (fd ? indicatorLabel(fd, first!.params) : "indicator")}` };
      }),
    ...(def?.placement.allowed.includes("pane") && !(inst.paneId !== MAIN_PANE && samePane.length === 1) ? [{ id: "new", label: "New pane" }] : []),
  ];

  return (
    <div
      ref={ref}
      role="menu"
      aria-label="Indicator actions"
      style={pos ? { left: pos.left, top: pos.top } : { visibility: "hidden" }}
      className="fixed z-50 w-60 rounded-md border border-line bg-raised py-1 text-sm shadow-xl max-md:inset-x-2 max-md:bottom-2 max-md:top-auto max-md:w-auto max-md:!left-2"
    >
      <Item icon={<MdSettings />} onClick={run(() => dispatch(setIndicatorDialog(id)))}>Settings…</Item>
      <Item icon={<MdContentCopy />} onClick={run(() => dispatch(duplicateIndicator(id)))} disabled={!def}>Duplicate</Item>
      <Item icon={<MdArrowUpward />} onClick={run(() => dispatch(reorderIndicator({ id, dir: -1 })))} disabled={at <= 0}>Move up in list</Item>
      <Item icon={<MdArrowDownward />} onClick={run(() => dispatch(reorderIndicator({ id, dir: 1 })))} disabled={at < 0 || at >= samePane.length - 1}>Move down in list</Item>
      {targets.length > 0 && (
        <>
          <div className="mt-1 border-t border-line px-3 pb-0.5 pt-1.5 text-[11px] uppercase tracking-wide text-muted">Move to</div>
          {targets.map((t) => (
            <Item key={t.id} icon={t.id === "new" ? <MdOpenInNew /> : <MdVerticalSplit />} onClick={run(() => dispatch(moveIndicator({ id, target: t.id })))} disabled={locked}>
              {t.label}
            </Item>
          ))}
        </>
      )}
      <div className="my-1 border-t border-line" />
      <Item icon={locked ? <PiLockSimpleOpen /> : <PiLockSimple />} onClick={run(() => dispatch(setIndicatorLocked({ id, locked: !locked })))}>{locked ? "Unlock" : "Lock settings"}</Item>
      <Item icon={<MdRestartAlt />} onClick={run(() => dispatch(resetIndicator(id)))} disabled={locked || !def}>Reset to defaults</Item>
      <Item icon={<MdDeleteOutline />} onClick={run(() => dispatch(removeIndicator(id)))} disabled={locked} danger>Remove</Item>
      {locked && <p className="px-3 pb-1 pt-1.5 text-xs text-muted">Locked: unlock to edit, move or remove.</p>}
    </div>
  );
}

function Item({ icon, children, onClick, disabled, danger }: { icon: ReactNode; children: ReactNode; onClick: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={clsx(
        "flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-hover disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent max-md:py-2.5",
        danger ? "text-down" : "text-fg",
      )}
    >
      <span className="text-base text-muted">{icon}</span>
      <span className="truncate">{children}</span>
    </button>
  );
}
