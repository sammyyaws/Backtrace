import type { IconType } from "react-icons";
import { BsCursor } from "react-icons/bs";
import { MdOutlineStraighten, MdOutlineTextFields } from "react-icons/md";
import { PiChartLine, PiCrosshairSimple, PiEraser, PiGridFour, PiLineSegment, PiRectangle, PiSelectionAll, PiWaveSawtooth } from "react-icons/pi";
import {
  TbAngle, TbArrowBigDownLines, TbArrowBigUpLines, TbArrowDownRight, TbArrowNarrowRight, TbArrowRampRight, TbArrowUpRight,
  TbArrowsDiagonal, TbArrowsDiagonal2, TbArrowsDiff, TbArrowsHorizontal, TbArrowsJoin, TbArrowsMaximize, TbArrowsSplit, TbArrowsVertical, TbBorderAll,
  TbBracketsAngle, TbBrush, TbBubbleText, TbCalendar, TbCalendarStats, TbChartArcs, TbChartArcs3, TbChartArrows, TbChartArrowsVertical, TbChartCandle,
  TbChartDots, TbChartPpf, TbCircle, TbCircles, TbCone, TbFlag, TbFocus2, TbGhost2, TbGitFork, TbGrid3X3, TbGrid4X4, TbHighlight, TbInfoCircle, TbLadder,
  TbLayoutDistributeHorizontal, TbLetterCase, TbLine, TbMathFunction, TbMessage2, TbMoodSmile, TbNote, TbOval, TbPin, TbPlus, TbPolygon,
  TbPresentationAnalytics, TbRectangle, TbRoute, TbRuler2, TbRulerMeasure, TbSeparatorVertical, TbShape2, TbSignRight, TbSlashes, TbSpiral,
  TbSquareRotated, TbStairs, TbStairsUp, TbTag, TbTextCaption, TbTimeline, TbTrendingDown, TbTrendingUp, TbTrendingUp3, TbTriangle,
  TbTriangleInverted, TbTypography, TbUserCircle, TbVector, TbVectorBezier, TbVectorTriangle, TbWaveSawTool, TbWaveSine, TbWaveSquare,
} from "react-icons/tb";
import type { AnyTool, ToolCategory } from "@/lib/drawing/types";
import type { PointerMode } from "@/store/slices/toolsSlice";

/**
 * Toolbar presentation for the drawing engine. WHAT tools exist lives in lib/drawing/registry.ts;
 * this file only chooses icons: pointer modes, tool categories, and one icon per tool (used by the
 * tool picker, the favourites bar and the Drawings panel). A test checks every tool has one.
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

/**
 * One icon per drawing tool, chosen to hint at its shape (Tabler icons). Tools without an entry fall
 * back to their category icon, but `drawingTools.test.ts` fails if any tool is missing, so a new tool
 * gets an icon when it is added.
 */
export const TOOL_ICONS: Record<string, IconType> = {
  // Lines
  trendline: TbLine,
  "extended-line": TbArrowsDiagonal2,
  "trend-angle": TbAngle,
  "horizontal-line": TbArrowsHorizontal,
  "horizontal-ray": TbArrowNarrowRight,
  "vertical-line": TbArrowsVertical,
  "cross-line": TbPlus,
  ray: TbArrowUpRight,
  "info-line": TbInfoCircle,
  "trendline-arrows": TbArrowsDiagonal,
  // Channels
  "parallel-channel": TbSlashes,
  "regression-trend": TbTrendingUp,
  "regression-trend-channel": TbChartDots,
  "flat-top-bottom": TbLayoutDistributeHorizontal,
  "disjoint-channel": TbBracketsAngle,
  "andrews-pitchfork": TbGitFork,
  "schiff-pitchfork": TbArrowsSplit,
  "modified-schiff-pitchfork": TbArrowsJoin,
  "inside-pitchfork": TbArrowsDiff,
  // Shapes
  rectangle: TbRectangle,
  "rotated-rectangle": TbSquareRotated,
  path: TbRoute,
  brush: TbBrush,
  highlighter: TbHighlight,
  circle: TbCircle,
  ellipse: TbOval,
  triangle: TbTriangle,
  arc: TbChartArcs,
  curve: TbVectorBezier,
  polyline: TbTimeline,
  polygon: TbPolygon,
  // Fibonacci
  "fib-retracement": TbStairs,
  "fib-extension": TbStairsUp,
  "fib-channel": TbLadder,
  "fib-time-zone": TbSeparatorVertical,
  "fib-speed-fan": TbChartArrows,
  "fib-trend-time": TbCalendarStats,
  "fib-circles": TbCircles,
  "fib-spiral": TbSpiral,
  "fib-arcs": TbChartArcs3,
  "fib-wedge": TbCone,
  pitchfan: TbChartArrowsVertical,
  // Gann
  "gann-box": TbBorderAll,
  "gann-square-fixed": TbGrid3X3,
  "gann-square": TbGrid4X4,
  "gann-fan": TbArrowsMaximize,
  "gann-square-9": TbFocus2,
  // Patterns
  "elliott-impulse": TbWaveSawTool,
  "elliott-correction": TbTrendingDown,
  "elliott-triangle": TbVectorTriangle,
  "elliott-double-combo": TbWaveSine,
  "elliott-triple-combo": TbWaveSquare,
  abcd: TbLetterCase,
  "three-drives": TbTrendingUp3,
  "head-shoulders": TbUserCircle,
  xabcd: TbVector,
  cypher: TbShape2,
  "triangle-pattern": TbTriangleInverted,
  "three-point-pattern": TbChartPpf,
  // Measure and position
  "price-range": TbRuler2,
  "date-range": TbCalendar,
  "date-price-range": TbRulerMeasure,
  "long-position": TbArrowBigUpLines,
  "short-position": TbArrowBigDownLines,
  forecast: TbPresentationAnalytics,
  "bars-pattern": TbChartCandle,
  "ghost-feed": TbGhost2,
  projection: TbArrowRampRight,
  // Text and annotations
  text: TbTypography,
  "anchored-text": TbTextCaption,
  note: TbNote,
  callout: TbMessage2,
  "price-label": TbTag,
  "price-note": TbBubbleText,
  signpost: TbSignRight,
  "flag-mark": TbFlag,
  "arrow-marker": TbArrowDownRight,
  pin: TbPin,
  emoji: TbMoodSmile,
};

/** The icon for a tool: its own, or its category's as a fallback. */
export const toolIcon = (tool: Pick<AnyTool, "id" | "category">): IconType => TOOL_ICONS[tool.id] ?? CATEGORY_ICONS[tool.category];
