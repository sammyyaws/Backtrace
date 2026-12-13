import type { IconType } from "react-icons";
import { BsCursor } from "react-icons/bs";
import { MdOutlineStraighten, MdOutlineTextFields } from "react-icons/md";
import { PiCrosshairSimple, PiLineSegment, PiRectangle } from "react-icons/pi";
import { TbMathFunction } from "react-icons/tb";

/**
 * Left toolbar groups (SRS §4.2). The toolbar renders whatever is listed here.
 * When the Phase 2 drawing engine lands, each tool gets an engine definition
 * (lib/drawing/tools/*) and `available: true`.
 */
export interface ToolbarTool {
  id: string;
  label: string;
}

export interface ToolbarGroup {
  id: string;
  label: string;
  icon: IconType;
  available: boolean;
  tools: ToolbarTool[];
}

export const POINTER_MODES = [
  { id: "cursor", label: "Cursor", icon: BsCursor },
  { id: "crosshair", label: "Crosshair", icon: PiCrosshairSimple },
] as const;

export type PointerMode = (typeof POINTER_MODES)[number]["id"];

export const DRAWING_GROUPS: ToolbarGroup[] = [
  {
    id: "lines",
    label: "Line tools",
    icon: PiLineSegment,
    available: false,
    tools: [
      { id: "horizontal-line", label: "Horizontal line" },
      { id: "vertical-line", label: "Vertical line" },
      { id: "trendline", label: "Trendline" },
      { id: "ray", label: "Ray" },
      { id: "extended-line", label: "Extended line" },
      { id: "polyline", label: "Polyline" },
      { id: "channel", label: "Channel" },
    ],
  },
  {
    id: "shapes",
    label: "Geometric shapes",
    icon: PiRectangle,
    available: false,
    tools: [
      { id: "rectangle", label: "Rectangle" },
      { id: "circle", label: "Circle" },
      { id: "triangle", label: "Triangle" },
      { id: "freehand", label: "Freehand" },
      { id: "path", label: "Path" },
      { id: "parallel-channel", label: "Parallel channel" },
    ],
  },
  {
    id: "fibonacci",
    label: "Fibonacci tools",
    icon: TbMathFunction,
    available: false,
    tools: [
      { id: "fib-retracement", label: "Fibonacci retracement" },
      { id: "fib-extension", label: "Fibonacci extension" },
      { id: "fib-trend-extension", label: "Trend-based Fibonacci extension" },
      { id: "fib-channel", label: "Fibonacci channel" },
      { id: "fib-time-zones", label: "Fibonacci time zones" },
    ],
  },
  {
    id: "measure",
    label: "Measurement tools",
    icon: MdOutlineStraighten,
    available: false,
    tools: [
      { id: "price-range", label: "Price range" },
      { id: "date-range", label: "Date range" },
      { id: "date-price-range", label: "Date and price range" },
      { id: "long-position", label: "Long position" },
      { id: "short-position", label: "Short position" },
    ],
  },
  {
    id: "annotations",
    label: "Text and annotations",
    icon: MdOutlineTextFields,
    available: false,
    tools: [
      { id: "text", label: "Text" },
      { id: "note", label: "Note" },
      { id: "price-label", label: "Price label" },
      { id: "callout", label: "Callout" },
    ],
  },
];
