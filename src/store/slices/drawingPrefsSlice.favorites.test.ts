import { describe, expect, it } from "vitest";
import reducer, { DEFAULT_FAVORITES_BAR, initialDrawingPrefs, moveFavorite, sanitizePrefs, setFavoritesBar, toggleFavorite } from "./drawingPrefsSlice";

/** Favourite tools and the favourites bar (Drawing Tools Spec §8). */
describe("favourites bar prefs", () => {
  const withFavs = ["trend-line", "horizontal-line", "rectangle"].reduce((s, id) => reducer(s, toggleFavorite(id)), initialDrawingPrefs);

  it("reorders favourites and ignores moves past either end", () => {
    let s = reducer(withFavs, moveFavorite({ id: "rectangle", dir: -1 }));
    expect(s.favorites).toEqual(["trend-line", "rectangle", "horizontal-line"]);
    s = reducer(s, moveFavorite({ id: "trend-line", dir: -1 }));
    expect(s.favorites[0]).toBe("trend-line");
  });

  it("shows, hides and moves the bar, keeping the position inside 0..1", () => {
    let s = reducer(withFavs, setFavoritesBar({ visible: false }));
    expect(s.favoritesBar).toEqual({ ...DEFAULT_FAVORITES_BAR, visible: false });
    s = reducer(s, setFavoritesBar({ x: 0.8, y: 5 }));
    expect(s.favoritesBar).toMatchObject({ x: 0.8, y: DEFAULT_FAVORITES_BAR.y });
  });

  it("restores a saved bar and repairs a damaged one", () => {
    expect(sanitizePrefs({ favoritesBar: { visible: false, x: 0.2, y: 0.9 } }).favoritesBar).toEqual({ visible: false, x: 0.2, y: 0.9 });
    expect(sanitizePrefs({ favoritesBar: { visible: "yes", x: -1 } }).favoritesBar).toEqual(DEFAULT_FAVORITES_BAR);
    expect(sanitizePrefs({}).favoritesBar).toEqual(DEFAULT_FAVORITES_BAR);
  });
});
