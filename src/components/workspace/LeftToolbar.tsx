"use client";

import { useState, type ReactNode } from "react";
import { BsCursor } from "react-icons/bs";
import { MdOutlineTextFields, MdOutlineStraighten } from "react-icons/md";
import { PiCrosshairSimple, PiLineSegment, PiRectangle } from "react-icons/pi";
import { TbMathFunction } from "react-icons/tb";
import ToolButton from "./ToolButton";

type Pointer = "cursor" | "crosshair";

const PHASE2_TOOLS: { label: string; icon: ReactNode }[] = [
  { label: "Line tools", icon: <PiLineSegment size={18} /> },
  { label: "Geometric shapes", icon: <PiRectangle size={18} /> },
  { label: "Fibonacci tools", icon: <TbMathFunction size={18} /> },
  { label: "Measurement tools", icon: <MdOutlineStraighten size={18} /> },
  { label: "Text and annotations", icon: <MdOutlineTextFields size={18} /> },
];

/** Left drawing toolbar (SRS §3.1.2). Phase 1: selection controls only. */
export default function LeftToolbar() {
  const [pointer, setPointer] = useState<Pointer>("crosshair");

  return (
    <aside className="flex w-11 shrink-0 flex-col items-center gap-1 border-r border-slate-200 bg-white py-2 dark:border-slate-800 dark:bg-[#131722]">
      <ToolButton label="Cursor" active={pointer === "cursor"} onClick={() => setPointer("cursor")}>
        <BsCursor size={16} />
      </ToolButton>
      <ToolButton label="Crosshair" active={pointer === "crosshair"} onClick={() => setPointer("crosshair")}>
        <PiCrosshairSimple size={18} />
      </ToolButton>
      <div className="my-1 h-px w-6 bg-slate-300 dark:bg-slate-700" />
      {PHASE2_TOOLS.map((t) => (
        <ToolButton key={t.label} label={`${t.label} (Phase 2)`} disabled>
          {t.icon}
        </ToolButton>
      ))}
    </aside>
  );
}
