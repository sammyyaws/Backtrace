"use client";

import clsx from "clsx";
import { useState } from "react";
import {
  MdArrowDownward,
  MdArrowUpward,
  MdClose,
  MdErrorOutline,
  MdExpandLess,
  MdExpandMore,
  MdHourglassEmpty,
  MdMoreHoriz,
  MdSettings,
  MdVisibility,
  MdVisibilityOff,
} from "react-icons/md";
import { PiLockSimple } from "react-icons/pi";
import { MAIN_PANE, getIndicator, indicatorLabel, type IndicatorInstance } from "@/lib/indicators";
import IndicatorMenu from "@/components/indicators/IndicatorMenu";
import { useIndicatorView } from "@/components/indicators/useIndicatorView";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { closePane, movePane, removeIndicator, setIndicatorVisible, setPaneCollapsed } from "@/store/slices/indicatorsSlice";
import { setIndicatorDialog } from "@/store/slices/uiSlice";
import type { IndicatorChartAdapter } from "./IndicatorChartAdapter";
import type { InstanceStatus } from "./viewStore";

/**
 * Indicator legends drawn over the chart (Indicator SRS §8 "manage directly from the chart", §19.4).
 *
 * One block at the top of each pane: indicator name and parameters, its values at the crosshair
 * (or the latest bar), a status icon when something needs attention, and quick actions
 * (hide, settings, remove, more). Pane blocks also have pane controls (collapse, move, close).
 *
 * Only this component re-renders on crosshair moves (it reads the adapter's view store, not Redux).
 * The container ignores pointer events so the chart still pans underneath; only the rows react.
 */
export default function IndicatorLegends({ adapter }: { adapter: IndicatorChartAdapter }) {
  const view = useIndicatorView();
  const state = useAppSelector((s) => s.indicators);
  if (state.order.length === 0) return null;

  return (
    <>
      {view.layout.map((pane) => {
        const ids = state.order.filter((id) => state.byId[id]?.paneId === pane.paneId);
        if (ids.length === 0) return null;
        const isMain = pane.paneId === MAIN_PANE;
        const paneState = state.panes.find((p) => p.id === pane.paneId);
        const paneAt = state.panes.findIndex((p) => p.id === pane.paneId);
        return (
          <div
            key={pane.paneId}
            // Main pane: below the symbol/OHLC line. Other panes: at their top edge.
            // Clipped to the pane, so a busy legend never spills over the pane below.
            style={{ top: isMain ? undefined : pane.top + 2, maxHeight: Math.max(20, pane.height - (isMain ? 34 : 4)) }}
            className={clsx("pointer-events-none absolute left-2 right-16 z-10 flex flex-col items-start gap-px overflow-hidden", isMain && "top-7 max-md:top-11")}
          >
            {ids.map((id, i) => (
              <LegendRow
                key={id}
                inst={state.byId[id]}
                status={view.status[id]}
                values={adapter.legendValues(id, view.crosshair)}
                paneControls={
                  !isMain && i === 0 && paneState ? (
                    <PaneControls paneId={pane.paneId} collapsed={paneState.collapsed} canUp={paneAt > 0} canDown={paneAt < state.panes.length - 1} />
                  ) : null
                }
                compact={!!paneState?.collapsed}
              />
            ))}
          </div>
        );
      })}
    </>
  );
}

function LegendRow({ inst, status, values, paneControls, compact }: {
  inst: IndicatorInstance;
  status?: InstanceStatus;
  values: { key: string; label: string; color: string; text: string }[];
  paneControls: React.ReactNode;
  compact: boolean;
}) {
  const dispatch = useAppDispatch();
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [active, setActive] = useState(false);
  const def = getIndicator(inst.type);
  const label = inst.name ?? (def ? indicatorLabel(def, inst.params) : inst.type);
  const problem = status && status.state !== "ok";

  return (
    <div
      className={clsx(
        "group pointer-events-auto flex max-w-full items-center gap-1.5 rounded px-1 text-xs leading-5 hover:bg-panel/80",
        (active || menu) && "bg-panel/80",
        !inst.visible && "opacity-50",
      )}
      // Phones have no hover: a tap shows the row's buttons.
      onClick={() => setActive((a) => !a)}
    >
      <button
        type="button"
        className="truncate font-medium text-fg hover:underline"
        title={def?.name ?? inst.type}
        onClick={(e) => {
          e.stopPropagation();
          dispatch(setIndicatorDialog(inst.id));
        }}
      >
        {label}
      </button>
      {inst.locked && <PiLockSimple className="shrink-0 text-muted" size={12} aria-label="Locked" />}
      {problem && <StatusIcon status={status!} />}
      {!compact && inst.visible && !problem && (
        <span className="flex min-w-0 gap-1.5 truncate tabular-nums">
          {values.map((v) => (
            <span key={v.key} style={{ color: v.color }} title={v.label}>
              {v.text}
            </span>
          ))}
        </span>
      )}
      <span className={clsx("flex shrink-0 items-center", active || menu ? "flex" : "hidden group-hover:flex")} onClick={(e) => e.stopPropagation()}>
        <RowButton label={inst.visible ? "Hide" : "Show"} onClick={() => dispatch(setIndicatorVisible({ id: inst.id, visible: !inst.visible }))}>
          {inst.visible ? <MdVisibility /> : <MdVisibilityOff />}
        </RowButton>
        <RowButton label="Settings" onClick={() => dispatch(setIndicatorDialog(inst.id))}>
          <MdSettings />
        </RowButton>
        {!inst.locked && (
          <RowButton label="Remove" onClick={() => dispatch(removeIndicator(inst.id))}>
            <MdClose />
          </RowButton>
        )}
        <RowButton label="More" onClick={(e) => setMenu(menu ? null : e.currentTarget)}>
          <MdMoreHoriz />
        </RowButton>
        {paneControls}
      </span>
      {/* Pane collapse stays reachable while the row is collapsed and not hovered. */}
      {compact && <span className="flex group-hover:hidden" onClick={(e) => e.stopPropagation()}>{paneControls}</span>}
      {menu && <IndicatorMenu id={inst.id} anchor={menu} onClose={() => setMenu(null)} />}
    </div>
  );
}

function StatusIcon({ status }: { status: InstanceStatus }) {
  const msg = status.message ?? status.state;
  if (status.state === "error" || status.state === "unavailable") {
    return <MdErrorOutline className="shrink-0 text-down" size={14} aria-label={msg} title={msg} />;
  }
  return (
    <span className="flex min-w-0 items-center gap-1 truncate text-muted" title={msg}>
      <MdHourglassEmpty className="shrink-0" size={13} aria-hidden />
      <span className="truncate max-md:hidden">{msg}</span>
    </span>
  );
}

function PaneControls({ paneId, collapsed, canUp, canDown }: { paneId: string; collapsed: boolean; canUp: boolean; canDown: boolean }) {
  const dispatch = useAppDispatch();
  return (
    <>
      <span className="mx-0.5 h-3 w-px bg-line" aria-hidden />
      <RowButton label={collapsed ? "Expand pane" : "Collapse pane"} onClick={() => dispatch(setPaneCollapsed({ paneId, collapsed: !collapsed }))}>
        {collapsed ? <MdExpandMore /> : <MdExpandLess />}
      </RowButton>
      {canUp && (
        <RowButton label="Move pane up" onClick={() => dispatch(movePane({ paneId, dir: -1 }))}>
          <MdArrowUpward />
        </RowButton>
      )}
      {canDown && (
        <RowButton label="Move pane down" onClick={() => dispatch(movePane({ paneId, dir: 1 }))}>
          <MdArrowDownward />
        </RowButton>
      )}
      <RowButton label="Close pane" onClick={() => dispatch(closePane(paneId))}>
        <MdClose />
      </RowButton>
    </>
  );
}

function RowButton({ label, onClick, children }: { label: string; onClick: (e: React.MouseEvent<HTMLButtonElement>) => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className="flex h-5 w-5 items-center justify-center rounded text-[14px] text-muted hover:bg-hover hover:text-fg max-md:h-7 max-md:w-7 max-md:text-base"
    >
      {children}
    </button>
  );
}
