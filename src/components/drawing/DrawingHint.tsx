"use client";

import { MdClose, MdCheck } from "react-icons/md";
import { getTool } from "@/lib/drawing/registry";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { setActiveTool } from "@/store/slices/toolsSlice";
import { sendDrawingCommand } from "../chart/drawing/commands";

/** What to do next with the active tool, plus Finish/Cancel buttons (needed on touch screens, where there is no Enter/Esc). */
export default function DrawingHint() {
  const dispatch = useAppDispatch();
  const id = useAppSelector((s) => s.tools.activeToolId);
  const tool = id ? getTool(id) : undefined;
  if (!tool) return null;

  const c = tool.creation;
  const how =
    c.kind === "freehand" ? "Press and drag to draw"
    : c.kind === "multi" ? "Tap to add points, then Finish (or double-click)"
    : c.count === 1 ? "Click to place"
    : c.count === 2 ? "Click and drag, or click two points"
    : `Click ${c.count} points`;

  return (
    <div role="status" className="absolute bottom-10 left-1/2 z-20 flex max-w-[calc(100%-1rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-line bg-raised py-1 pl-3 pr-1 text-xs shadow-lg max-md:bottom-24">
      <span className="truncate"><b className="font-semibold">{tool.name}</b> <span className="text-muted">· {how}</span></span>
      {c.kind === "multi" && (
        <button type="button" onClick={() => sendDrawingCommand("finish")} className="flex items-center gap-0.5 rounded-full bg-accent px-2.5 py-1 font-medium text-on-accent">
          <MdCheck size={14} /> Finish
        </button>
      )}
      <button
        type="button"
        aria-label="Cancel drawing"
        onClick={() => {
          sendDrawingCommand("cancel");
          dispatch(setActiveTool(null));
        }}
        className="rounded-full p-1.5 text-muted hover:bg-hover hover:text-fg"
      >
        <MdClose size={14} />
      </button>
    </div>
  );
}
