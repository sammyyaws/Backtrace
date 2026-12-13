"use client";

import clsx from "clsx";
import { DRAWING_GROUPS, POINTER_MODES } from "@/config/drawingTools";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { setPointerMode } from "@/store/slices/toolsSlice";
import Divider from "./Divider";
import ToolButton from "./ToolButton";

/**
 * Left drawing toolbar (SRS §3.1.2). Renders src/config/drawingTools.ts.
 * `className` lets the mobile dock reuse it as an overlay rail.
 */
export default function LeftToolbar({ className }: { className?: string }) {
  const dispatch = useAppDispatch();
  const pointerMode = useAppSelector((s) => s.tools.pointerMode);

  return (
    <aside className={clsx("flex w-11 shrink-0 flex-col items-center gap-1 border-r border-line bg-panel py-2", className)}>
      {POINTER_MODES.map(({ id, label, icon: Icon }) => (
        <ToolButton key={id} label={label} active={pointerMode === id} onClick={() => dispatch(setPointerMode(id))}>
          <Icon size={17} />
        </ToolButton>
      ))}
      <Divider vertical={false} />
      {DRAWING_GROUPS.map(({ id, label, icon: Icon, available }) => (
        <ToolButton key={id} label={available ? label : `${label} (Phase 2)`} disabled={!available}>
          <Icon size={18} />
        </ToolButton>
      ))}
    </aside>
  );
}
