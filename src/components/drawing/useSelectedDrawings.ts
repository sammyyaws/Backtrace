import { useMemo } from "react";
import { getTool } from "@/lib/drawing/registry";
import type { AnyTool, Drawing, DrawingStyle, StyleCaps } from "@/lib/drawing/types";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { rememberToolStyle } from "@/store/slices/drawingPrefsSlice";
import { updateDrawings } from "@/store/slices/drawingsSlice";

/** The selected drawings that belong to the chart on screen, plus the union of what their tools can style. */
export function useSelectedDrawings() {
  const dispatch = useAppDispatch();
  const byId = useAppSelector((s) => s.drawings.byId);
  const selectedIds = useAppSelector((s) => s.drawings.selectedIds);

  const drawings = useMemo(() => selectedIds.map((id) => byId[id]).filter((d): d is Drawing => !!d), [byId, selectedIds]);
  const tools = useMemo(() => drawings.map((d) => getTool(d.tool)).filter((t): t is AnyTool => !!t), [drawings]);
  const caps = useMemo<StyleCaps>(
    () => ({
      line: tools.some((t) => t.styleCaps.line),
      fill: tools.some((t) => t.styleCaps.fill),
      text: tools.some((t) => t.styleCaps.text),
      arrows: tools.some((t) => t.styleCaps.arrows),
      extend: tools.some((t) => t.styleCaps.extend),
    }),
    [tools],
  );
  const ids = useMemo(() => drawings.map((d) => d.id), [drawings]);
  const first = drawings[0];

  /** Change style on every selected drawing as one undo step (continuous edits are merged). */
  const setStyle = (patch: Partial<DrawingStyle>, coalesce = "style") => {
    if (ids.length === 0) return;
    dispatch(updateDrawings({ ids, patch: { style: patch }, label: "Change style", coalesce: `${coalesce}:${Object.keys(patch).join(",")}` }));
    // Remember the look for next time (Spec §3.5): per tool, from the first selected drawing.
    if (first) dispatch(rememberToolStyle({ toolId: first.tool, style: { ...first.style, ...patch } }));
  };

  return { drawings, tools, caps, ids, first, setStyle };
}
