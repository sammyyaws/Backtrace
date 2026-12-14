"use client";

import clsx from "clsx";
import { useState } from "react";
import {
  MdAdd,
  MdArrowDownward,
  MdArrowUpward,
  MdContentCopy,
  MdDeleteOutline,
  MdErrorOutline,
  MdExpandLess,
  MdExpandMore,
  MdHourglassEmpty,
  MdMoreVert,
  MdSettings,
  MdVisibility,
  MdVisibilityOff,
} from "react-icons/md";
import { PiLockSimple } from "react-icons/pi";
import { MAIN_PANE, getIndicator, indicatorLabel, type IndicatorInstance } from "@/lib/indicators";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  duplicateIndicator,
  movePane,
  removeIndicator,
  setIndicatorVisible,
  setPaneCollapsed,
  setPaneVisible,
} from "@/store/slices/indicatorsSlice";
import { setIndicatorDialog, setIndicatorLibraryOpen } from "@/store/slices/uiSlice";
import IndicatorMenu from "./IndicatorMenu";
import { useIndicatorView } from "./useIndicatorView";

/**
 * Active Indicators panel (Indicator SRS §8, §19.3), a tab in the right sidebar.
 *
 * Lists every indicator grouped by pane: the main chart first, then each separate pane top to
 * bottom. Each row shows the name and parameters, overlay/pane, status, and actions (show/hide,
 * settings, duplicate, remove, more: reorder, move to pane, lock, reset). Pane headers can collapse,
 * hide and reorder their pane.
 */
export default function ActiveIndicatorsPanel() {
  const dispatch = useAppDispatch();
  const state = useAppSelector((s) => s.indicators);
  const view = useIndicatorView();
  const groups = [{ id: MAIN_PANE, pane: null as (typeof state.panes)[number] | null }, ...state.panes.map((p) => ({ id: p.id, pane: p }))];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center justify-between border-b border-line px-3 py-2">
        <span className="text-xs text-muted">{state.order.length === 0 ? "No indicators yet" : `${state.order.length} on this layout`}</span>
        <button
          type="button"
          onClick={() => dispatch(setIndicatorLibraryOpen(true))}
          className="flex h-7 items-center gap-1 rounded bg-accent px-2.5 text-xs font-medium text-on-accent hover:opacity-90"
        >
          <MdAdd size={16} /> Add indicator
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {state.order.length === 0 && (
          <p className="px-4 py-8 text-center text-sm text-muted">Indicators you add appear here, grouped by the pane they are drawn in.</p>
        )}
        {groups.map(({ id: paneId, pane }, gi) => {
          const ids = state.order.filter((id) => state.byId[id]?.paneId === paneId);
          if (ids.length === 0) return null;
          const paneAt = gi - 1;
          return (
            <section key={paneId} aria-label={pane ? `Pane ${paneAt + 1}` : "Main chart"} className="border-b border-line/60">
              <header className="flex h-8 items-center gap-1 bg-panel/60 px-3">
                <span className="flex-1 text-[11px] font-semibold uppercase tracking-wide text-muted">{pane ? `Pane ${paneAt + 1}` : "Main chart"}</span>
                {pane && (
                  <>
                    <Icon label={pane.visible ? "Hide pane" : "Show pane"} onClick={() => dispatch(setPaneVisible({ paneId, visible: !pane.visible }))}>
                      {pane.visible ? <MdVisibility /> : <MdVisibilityOff />}
                    </Icon>
                    <Icon label={pane.collapsed ? "Expand pane" : "Collapse pane"} onClick={() => dispatch(setPaneCollapsed({ paneId, collapsed: !pane.collapsed }))}>
                      {pane.collapsed ? <MdExpandMore /> : <MdExpandLess />}
                    </Icon>
                    <Icon label="Move pane up" disabled={paneAt === 0} onClick={() => dispatch(movePane({ paneId, dir: -1 }))}>
                      <MdArrowUpward />
                    </Icon>
                    <Icon label="Move pane down" disabled={paneAt === state.panes.length - 1} onClick={() => dispatch(movePane({ paneId, dir: 1 }))}>
                      <MdArrowDownward />
                    </Icon>
                  </>
                )}
              </header>
              <ul>
                {ids.map((id) => (
                  <Row key={id} inst={state.byId[id]} status={view.status[id]} />
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function Row({ inst, status }: { inst: IndicatorInstance; status?: { state: string; message?: string } }) {
  const dispatch = useAppDispatch();
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const def = getIndicator(inst.type);
  const label = inst.name ?? (def ? indicatorLabel(def, inst.params) : inst.type);
  const color = def ? inst.styles.outputs?.[def.outputs[0].key]?.color : undefined;
  const bad = status && (status.state === "error" || status.state === "unavailable");
  const waiting = status && !bad && status.state !== "ok";

  return (
    <li className={clsx("group flex min-h-10 items-center gap-2 px-3 hover:bg-hover", !inst.visible && "opacity-60")}>
      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color ?? "var(--color-muted)" }} aria-hidden />
      <button type="button" onClick={() => dispatch(setIndicatorDialog(inst.id))} className="min-w-0 flex-1 text-left" title={def?.name ?? inst.type}>
        <span className="block truncate text-sm text-fg">{label}</span>
        <span className="flex items-center gap-1 text-[11px] text-muted">
          {def ? (inst.paneId === MAIN_PANE ? "On chart" : "Own pane") : "Unavailable"}
          {inst.locked && <PiLockSimple aria-label="Locked" />}
          {bad && <MdErrorOutline className="text-down" />}
          {waiting && <MdHourglassEmpty />}
          {status?.message && <span className={clsx("truncate", bad && "text-down")}>· {status.message}</span>}
        </span>
      </button>
      <Icon label={inst.visible ? "Hide" : "Show"} onClick={() => dispatch(setIndicatorVisible({ id: inst.id, visible: !inst.visible }))}>
        {inst.visible ? <MdVisibility /> : <MdVisibilityOff />}
      </Icon>
      <span className="flex items-center md:hidden md:group-hover:flex">
        <Icon label="Settings" onClick={() => dispatch(setIndicatorDialog(inst.id))}>
          <MdSettings />
        </Icon>
        <Icon label="Duplicate" disabled={!def} onClick={() => dispatch(duplicateIndicator(inst.id))}>
          <MdContentCopy />
        </Icon>
        <Icon label="Remove" disabled={inst.locked} onClick={() => dispatch(removeIndicator(inst.id))}>
          <MdDeleteOutline />
        </Icon>
      </span>
      <Icon label="More actions" onClick={(e) => setMenu(menu ? null : e.currentTarget)}>
        <MdMoreVert />
      </Icon>
      {menu && <IndicatorMenu id={inst.id} anchor={menu} onClose={() => setMenu(null)} />}
    </li>
  );
}

function Icon({ label, onClick, disabled, children }: { label: string; onClick: (e: React.MouseEvent<HTMLButtonElement>) => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-base text-muted hover:bg-panel hover:text-fg disabled:opacity-30 max-md:h-9 max-md:w-9"
    >
      {children}
    </button>
  );
}
