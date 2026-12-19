import { describe, expect, it } from "vitest";
import { prependOlder } from "./useOlderHistory";

const bar = (time: number) => ({ time, open: 1, high: 1, low: 1, close: 1 });

describe("prependOlder", () => {
  it("adds only bars older than the first loaded one, in order", () => {
    expect(prependOlder([bar(300), bar(360)], [bar(180), bar(240), bar(300)]).map((c) => c.time)).toEqual([180, 240, 300, 360]);
    expect(prependOlder([bar(300)], [bar(300), bar(360)]).map((c) => c.time)).toEqual([300]);
  });
});
