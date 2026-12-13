"use client";

import clsx from "clsx";
import { useMemo, useState } from "react";
import { MdSearch } from "react-icons/md";
import { PiArrowLineDown, PiArrowLineUp, PiEye, PiEyeSlash, PiLinkSimple, PiLinkSimpleBreak, PiLockSimple, PiLockSimpleOpen, PiTrash } from "react-icons/pi";
import { CATEGORY_ICONS } from "@/config/drawingTools";
import { getTool } from "@/lib/drawing/registry";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { groupSelection, removeDrawings, reorder, setSelection, toggleSelection, ungroupSelection, updateDrawing } from "@/store/slices/drawingsSlice";
import { setDrawingDialogOpen } from "@/store/slices/uiSlice";
import ToolButton from "../workspace/ToolButton";

/**
 * Drawing management list for the open chart (Drawing Tools Spec §6.3): find, select, rename (in
 * settings), show/hide, lock, delete, group and reorder drawings.
 */
export default function DrawingsPanel() {
  const dispatch = useAppDispatch();
  const instrumentId = useAppSelector((s) => s.chart.instrumentId);
  const { byId, order, selectedIds } = useAppSelector((s) => s.drawings);
  const [query, setQuery] = useState("");

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...order]
      .reverse() // front-most first
      .map((id) => byId[id])
      .filter((d) => d.instrumentId === instrumentId && (!q || d.name.toLowerCase().includes(q) || d.tool.includes(q)));
  }, [order, byId, instrumentId, query]);

  const selected = selectedIds.map((id) => byId[id]).filter(Boolean);
  const canGroup = selected.length > 1;
  const canUngroup = selected.some((d) => d.groupId);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1 border-b border-line px-2 py-1.5">
        <MdSearch size={15} className="shrink-0 text-muted" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search drawings" aria-label="Search drawings" className="h-7 min-w-0 flex-1 bg-transparent text-xs text-fg outline-none placeholder:text-muted" />
      </div>

      <div className="flex items-center gap-0.5 border-b border-line px-1.5 py-1" role="toolbar" aria-label="Selected drawings">
        <ToolButton label="Group selected" disabled={!canGroup} onClick={() => dispatch(groupSelection())}><PiLinkSimple size={15} /></ToolButton>
        <ToolButton label="Ungroup" disabled={!canUngroup} onClick={() => dispatch(ungroupSelection())}><PiLinkSimpleBreak size={15} /></ToolButton>
        <ToolButton label="Bring to front" disabled={selected.length === 0} onClick={() => dispatch(reorder({ ids: selectedIds, to: "front" }))}><PiArrowLineUp size={15} /></ToolButton>
        <ToolButton label="Send to back" disabled={selected.length === 0} onClick={() => dispatch(reorder({ ids: selectedIds, to: "back" }))}><PiArrowLineDown size={15} /></ToolButton>
        <ToolButton label="Delete selected" className="ml-auto" disabled={selected.length === 0 || selected.every((d) => d.locked)} onClick={() => dispatch(removeDrawings(selectedIds))}><PiTrash size={15} /></ToolButton>
      </div>

      {items.length === 0 ? (
        <p className="px-4 py-8 text-center text-xs text-muted">
          {query ? "No drawing matches." : "No drawings on this chart yet. Pick a tool from the left toolbar."}
        </p>
      ) : (
        <ul className="min-h-0 flex-1 overflow-y-auto" aria-label="Drawings">
          {items.map((d) => {
            const tool = getTool(d.tool);
            const Icon = tool ? CATEGORY_ICONS[tool.category] : undefined;
            const isSel = selectedIds.includes(d.id);
            return (
              <li key={d.id} className={clsx("group flex items-center gap-1 border-b border-line/50 pl-2 pr-1", isSel ? "bg-hover" : "hover:bg-hover/60")}>
                <button
                  type="button"
                  className={clsx("flex min-w-0 flex-1 items-center gap-2 py-2 text-left text-xs max-md:py-2.5", !d.visible && "opacity-50")}
                  onClick={(e) => dispatch(e.shiftKey || e.ctrlKey || e.metaKey ? toggleSelection(d.id) : setSelection([d.id]))}
                  onDoubleClick={() => dispatch(setDrawingDialogOpen(true))}
                >
                  <span className="h-2.5 w-2.5 shrink-0 rounded-sm border border-line" style={{ background: d.style.lineColor }} />
                  {Icon && <Icon size={14} className="shrink-0 text-muted" />}
                  <span className="min-w-0 flex-1 truncate text-fg">{d.name}</span>
                  {d.groupId && <PiLinkSimple size={12} className="shrink-0 text-muted" aria-label="Grouped" />}
                </button>
                <ToolButton label={d.visible ? "Hide" : "Show"} onClick={() => dispatch(updateDrawing({ id: d.id, patch: { visible: !d.visible }, label: d.visible ? "Hide" : "Show" }))}>
                  {d.visible ? <PiEye size={14} /> : <PiEyeSlash size={14} />}
                </ToolButton>
                <ToolButton label={d.locked ? "Unlock" : "Lock"} active={d.locked} onClick={() => dispatch(updateDrawing({ id: d.id, patch: { locked: !d.locked }, label: d.locked ? "Unlock" : "Lock" }))}>
                  {d.locked ? <PiLockSimple size={14} /> : <PiLockSimpleOpen size={14} />}
                </ToolButton>
                <ToolButton label="Delete" disabled={d.locked} onClick={() => dispatch(removeDrawings([d.id]))}>
                  <PiTrash size={14} />
                </ToolButton>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
