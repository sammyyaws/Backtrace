import { describe, expect, it } from "vitest";
import { TOOLS } from "@/lib/drawing/registry";
import { TOOL_ICONS } from "./drawingTools";

describe("drawing tool icons", () => {
  it("every drawing tool has its own icon", () => {
    expect(TOOLS.filter((t) => !TOOL_ICONS[t.id]).map((t) => t.id)).toEqual([]);
  });
  it("no icon is used by two tools", () => {
    const seen = new Map<unknown, string>();
    const dupes: string[] = [];
    for (const [id, icon] of Object.entries(TOOL_ICONS)) {
      if (seen.has(icon)) dupes.push(`${seen.get(icon)} / ${id}`);
      seen.set(icon, id);
    }
    expect(dupes).toEqual([]);
  });
  it("has no icons for tools that don't exist", () => {
    const ids = new Set(TOOLS.map((t) => t.id));
    expect(Object.keys(TOOL_ICONS).filter((id) => !ids.has(id))).toEqual([]);
  });
});
