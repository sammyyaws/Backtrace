import type { IconType } from "react-icons";
import { BsCursor } from "react-icons/bs";
import { MdOutlineStraighten, MdOutlineTextFields } from "react-icons/md";
import { PiChartLine, PiCrosshairSimple, PiEraser, PiGridFour, PiLineSegment, PiRectangle, PiSelectionAll, PiWaveSawtooth } from "react-icons/pi";
import { TbMathFunction } from "react-icons/tb";
import type { ToolCategory } from "@/lib/drawing/types";
import type { PointerMode } from "@/store/slices/toolsSlice";

/**
 * Toolbar presentation for the drawing engine. WHAT tools exist lives in lib/drawing/registry.ts;
 * this file only chooses icons for the pointer modes and tool categories.
 */

export const POINTER_MODES: { id: PointerMode; label: string; icon: IconType }[] = [
  { id: "cursor", label: "Cursor", icon: BsCursor },
  { id: "crosshair", label: "Crosshair", icon: PiCrosshairSimple },
  { id: "select", label: "Select drawings (drag a box)", icon: PiSelectionAll },
  { id: "eraser", label: "Eraser (click a drawing to delete it)", icon: PiEraser },
];

export const CATEGORY_ICONS: Record<ToolCategory, IconType> = {
  lines: PiLineSegment,
  channels: PiChartLine,
  shapes: PiRectangle,
  fibonacci: TbMathFunction,
  gann: PiGridFour,
  patterns: PiWaveSawtooth,
  measure: MdOutlineStraighten,
  annotations: MdOutlineTextFields,
};

export type { PointerMode };
