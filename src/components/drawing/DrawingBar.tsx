"use client";

import { PiCopy, PiEye, PiEyeSlash, PiGear, PiLockSimple, PiLockSimpleOpen, PiTrash } from "react-icons/pi";
import { LINE_STYLES, LINE_WIDTHS } from "@/lib/drawing/style";
import { useAppDispatch } from "@/store/hooks";
import { removeDrawings, updateDrawings } from "@/store/slices/drawingsSlice";
import { setDrawingDialogOpen } from "@/store/slices/uiSlice";
import { useAppSelector } from "@/store/hooks";
import { sendDrawingCommand } from "../chart/drawing/commands";
import ToolButton from "../workspace/ToolButton";
import { ColorButton } from "./ColorPicker";
import { useSelectedDrawings } from "./useSelectedDrawings";

/**
 * Floating quick-edit bar shown over the chart while drawings are selected
 * (Drawing Tools Spec §4, §6.2). Colour, thickness, line style, lock, hide, duplicate, delete,
 * and a button for the full settings dialog. Edits apply to the whole selection.
 */
export default function DrawingBar() {
  const dispatch = useAppDispatch();
  const { drawings, caps, ids, first, setStyle } = useSelectedDrawings();
  const dialogOpen = useAppSelector((s) => s.ui.drawingDialogOpen);
  if (!first || dialogOpen) return null;

  const locked = drawings.every((d) => d.locked);
  const hidden = drawings.every((d) => !d.visible);
  const s = first.style;
  const title = drawings.length === 1 ? first.name : `${drawings.length} drawings`;

  return (
    <div
      role="toolbar"
      aria-label={`Edit ${title}`}
      className="absolute left-1/2 top-2 z-20 flex max-w-[calc(100%-1rem)] -translate-x-1/2 items-center gap-1 overflow-x-auto rounded-lg border border-line bg-raised px-1.5 py-1 shadow-xl max-md:top-12"
    >
      <span className="hidden max-w-32 truncate px-1 text-xs text-muted lg:block">{title}</span>
      {caps.line && (
        <ColorButton label="Line colour" color={s.lineColor} opacity={s.lineOpacity} onChange={(c) => setStyle({ lineColor: c }, "line")} onOpacity={(o) => setStyle({ lineOpacity: o }, "line")} />
      )}
      {caps.fill && (
        <ColorButton label="Fill colour" color={s.fillColor} opacity={s.fillOpacity} onChange={(c) => setStyle({ fillColor: c, fillEnabled: true }, "fill")} onOpacity={(o) => setStyle({ fillOpacity: o, fillEnabled: true }, "fill")}>
          F
        </ColorButton>
      )}
      {caps.text && (
        <ColorButton label="Text colour" color={s.textColor} opacity={s.textOpacity} onChange={(c) => setStyle({ textColor: c }, "text")} onOpacity={(o) => setStyle({ textOpacity: o }, "text")}>
          T
        </ColorButton>
      )}
      {caps.line && (
        <>
          <select
            aria-label="Line thickness"
            value={Math.round(s.lineWidth)}
            onChange={(e) => setStyle({ lineWidth: Number(e.target.value) })}
            className="h-7 rounded border border-line bg-transparent px-1 text-xs text-fg max-md:h-9 [&>option]:bg-raised"
          >
            {[...new Set([...LINE_WIDTHS, Math.round(s.lineWidth)])].sort((a, b) => a - b).map((w) => (
              <option key={w} value={w}>{w}px</option>
            ))}
          </select>
          <select
            aria-label="Line style"
            value={s.lineStyle}
            onChange={(e) => setStyle({ lineStyle: e.target.value as typeof s.lineStyle })}
            className="h-7 rounded border border-line bg-transparent px-1 text-xs capitalize text-fg max-md:h-9 [&>option]:bg-raised"
          >
            {LINE_STYLES.map((l) => (
              <option key={l} value={l}>{l}</option>
            ))}
          </select>
        </>
      )}
      <span className="mx-0.5 h-5 w-px shrink-0 bg-line" />
      <ToolButton label={locked ? "Unlock" : "Lock (prevents moving and deleting)"} active={locked} onClick={() => dispatch(updateDrawings({ ids, patch: { locked: !locked }, label: locked ? "Unlock" : "Lock" }))}>
        {locked ? <PiLockSimple size={16} /> : <PiLockSimpleOpen size={16} />}
      </ToolButton>
      <ToolButton label={hidden ? "Show" : "Hide"} onClick={() => dispatch(updateDrawings({ ids, patch: { visible: hidden }, label: hidden ? "Show" : "Hide" }))}>
        {hidden ? <PiEyeSlash size={16} /> : <PiEye size={16} />}
      </ToolButton>
      <ToolButton label="Duplicate (Ctrl+D)" onClick={() => sendDrawingCommand("duplicate")}>
        <PiCopy size={16} />
      </ToolButton>
      <ToolButton label="Settings" onClick={() => dispatch(setDrawingDialogOpen(true))}>
        <PiGear size={16} />
      </ToolButton>
      <ToolButton label="Delete (Del)" disabled={locked} onClick={() => dispatch(removeDrawings(ids))}>
        <PiTrash size={16} />
      </ToolButton>
    </div>
  );
}
