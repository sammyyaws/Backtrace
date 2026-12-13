import type { AnyTool, Anchor, ToolCategory } from "./types";
import { ANNOTATION_TOOLS } from "./tools/annotations";
import { CHANNEL_TOOLS } from "./tools/channels";
import { FIB_TOOLS } from "./tools/fibonacci";
import { GANN_TOOLS } from "./tools/gann";
import { LINE_TOOLS } from "./tools/lines";
import { MEASURE_TOOLS } from "./tools/measure";
import { PATTERN_TOOLS } from "./tools/patterns";
import { SHAPE_TOOLS } from "./tools/shapes";

/**
 * The tool registry: the single list of drawing tools (Drawing Tools Spec §2.2-2.9).
 * To add a tool, define it in the matching file under ./tools and add it to that file's export;
 * the toolbar, properties editor, persistence and tests all pick it up from here.
 * (Cursor, crosshair, eraser and selection are pointer MODES, not drawing tools.)
 */

export const CATEGORIES: { id: ToolCategory; name: string }[] = [
  { id: "lines", name: "Lines" },
  { id: "channels", name: "Channels" },
  { id: "shapes", name: "Shapes" },
  { id: "fibonacci", name: "Fibonacci" },
  { id: "gann", name: "Gann" },
  { id: "patterns", name: "Patterns" },
  { id: "measure", name: "Measure & Position" },
  { id: "annotations", name: "Text & Annotations" },
];

export const TOOLS: AnyTool[] = [
  ...LINE_TOOLS,
  ...CHANNEL_TOOLS,
  ...SHAPE_TOOLS,
  ...FIB_TOOLS,
  ...GANN_TOOLS,
  ...PATTERN_TOOLS,
  ...MEASURE_TOOLS,
  ...ANNOTATION_TOOLS,
];

const BY_ID = new Map<string, AnyTool>(TOOLS.map((t) => [t.id, t]));

if (BY_ID.size !== TOOLS.length) {
  const seen = new Set<string>();
  for (const t of TOOLS) {
    if (seen.has(t.id)) throw new Error(`Duplicate drawing tool id: ${t.id}`);
    seen.add(t.id);
  }
}

export const getTool = (id: string): AnyTool | undefined => BY_ID.get(id);
export const toolsIn = (category: ToolCategory) => TOOLS.filter((t) => t.category === category);

/** How many anchors the tool needs before it is complete (freehand and multi-point tools have no fixed count). */
export function fixedAnchorCount(tool: AnyTool): number | null {
  return tool.creation.kind === "points" ? tool.creation.count : null;
}

/** Anchors a tool needs to be drawable at all. */
export function minAnchors(tool: AnyTool): number {
  switch (tool.creation.kind) {
    case "points": return tool.creation.count;
    case "multi": return tool.creation.min;
    default: return 2;
  }
}

/** Finish a drawing's anchors (fills derived anchors such as a position's stop). */
export const completeAnchors = (tool: AnyTool, anchors: Anchor[]): Anchor[] => (tool.complete ? tool.complete(anchors) : anchors);

/**
 * Anchors for a PREVIEW while the drawing is still being placed. The cursor position fills every
 * anchor that has not been clicked yet, so a tool's build() always receives a full set and never
 * has to special-case "not enough points" (Spec §3.1 live preview).
 */
export function padDraft(tool: AnyTool, placed: Anchor[], cursor: Anchor): Anchor[] {
  const want = tool.creation.kind === "points" ? tool.creation.count : Math.max(minAnchors(tool), placed.length + 1);
  const out = placed.slice(0, want);
  while (out.length < want) out.push({ ...cursor });
  return out;
}
