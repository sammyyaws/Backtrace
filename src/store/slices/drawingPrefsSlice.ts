import { createSlice, nanoid, type PayloadAction } from "@reduxjs/toolkit";
import { isHex, pushRecent } from "@/lib/drawing/colors";
import { sanitizeStyle } from "@/lib/drawing/style";
import { getTool } from "@/lib/drawing/registry";
import type { DrawingStyle } from "@/lib/drawing/types";

/**
 * Drawing preferences that follow the USER, not the workspace (Drawing Tools Spec §3.2, §3.5):
 * recent and custom colours, default colour, remembered style per tool, favourites, templates.
 * Stored in IndexedDB `meta` under "drawingPrefs".
 */

export interface StyleTemplate {
  id: string;
  name: string;
  toolId: string;
  style: DrawingStyle;
  props: Record<string, unknown>;
}

export interface DrawingPrefsState {
  recentColors: string[];
  customColors: string[];
  /** Colour for new drawings; null = each tool's own default. */
  defaultColor: string | null;
  /** Last style used per tool (applies to the next drawing of that tool). */
  toolStyles: Record<string, DrawingStyle>;
  favorites: string[];
  recentTools: string[];
  templates: StyleTemplate[];
  /** Snap points to candle OHLC values. */
  magnet: boolean;
  /** Stay in the drawing tool after finishing a drawing. */
  keepDrawing: boolean;
  /** Floating favourites bar on the chart (Drawing Tools Spec §8 "favourite tools"). */
  favoritesBar: FavoritesBarPrefs;
  loaded: boolean;
}

/**
 * Where the favourites bar sits, as fractions (0..1) of the chart area, so it stays in place when the
 * window or phone rotates. `x`/`y` are the bar's top-left corner.
 */
export interface FavoritesBarPrefs {
  visible: boolean;
  x: number;
  y: number;
}

export const DEFAULT_FAVORITES_BAR: FavoritesBarPrefs = { visible: true, x: 0.3, y: 0.1 };

const unitOr = (v: unknown, d: number) => (typeof v === "number" && v >= 0 && v <= 1 ? v : d);

export const initialDrawingPrefs: DrawingPrefsState = {
  recentColors: [],
  customColors: [],
  defaultColor: null,
  toolStyles: {},
  favorites: [],
  recentTools: [],
  templates: [],
  magnet: false,
  keepDrawing: false,
  favoritesBar: DEFAULT_FAVORITES_BAR,
  loaded: false,
};

const hexList = (raw: unknown, max: number): string[] =>
  Array.isArray(raw) ? [...new Set(raw.filter(isHex).map((c) => c.toLowerCase()))].slice(0, max) : [];
const toolList = (raw: unknown, max: number): string[] =>
  Array.isArray(raw) ? [...new Set(raw.filter((t): t is string => typeof t === "string" && !!getTool(t)))].slice(0, max) : [];

/** Validate stored preferences (IndexedDB data can be old or damaged). */
export function sanitizePrefs(raw: unknown): DrawingPrefsState {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = initialDrawingPrefs;
  const toolStyles: Record<string, DrawingStyle> = {};
  if (r.toolStyles && typeof r.toolStyles === "object") {
    for (const [id, style] of Object.entries(r.toolStyles as Record<string, unknown>)) if (getTool(id)) toolStyles[id] = sanitizeStyle(style);
  }
  const templates: StyleTemplate[] = [];
  if (Array.isArray(r.templates)) {
    for (const t of r.templates.slice(0, 100)) {
      const o = (t && typeof t === "object" ? t : {}) as Record<string, unknown>;
      const tool = typeof o.toolId === "string" ? getTool(o.toolId) : undefined;
      if (!tool || typeof o.id !== "string" || typeof o.name !== "string") continue;
      templates.push({ id: o.id, name: o.name.slice(0, 60), toolId: tool.id, style: sanitizeStyle(o.style), props: tool.sanitizeProps(o.props) as Record<string, unknown> });
    }
  }
  return {
    recentColors: hexList(r.recentColors, 12),
    customColors: hexList(r.customColors, 40),
    defaultColor: isHex(r.defaultColor) ? r.defaultColor.toLowerCase() : d.defaultColor,
    toolStyles,
    favorites: toolList(r.favorites, 60),
    recentTools: toolList(r.recentTools, 8),
    templates,
    magnet: typeof r.magnet === "boolean" ? r.magnet : d.magnet,
    keepDrawing: typeof r.keepDrawing === "boolean" ? r.keepDrawing : d.keepDrawing,
    favoritesBar: (() => {
      const b = (r.favoritesBar && typeof r.favoritesBar === "object" ? r.favoritesBar : {}) as Record<string, unknown>;
      return { visible: typeof b.visible === "boolean" ? b.visible : DEFAULT_FAVORITES_BAR.visible, x: unitOr(b.x, DEFAULT_FAVORITES_BAR.x), y: unitOr(b.y, DEFAULT_FAVORITES_BAR.y) };
    })(),
    loaded: true,
  };
}

const slice = createSlice({
  name: "drawingPrefs",
  initialState: initialDrawingPrefs,
  reducers: {
    prefsLoaded: (_state, action: PayloadAction<DrawingPrefsState>) => action.payload,
    colorUsed(state, action: PayloadAction<string>) {
      if (isHex(action.payload)) state.recentColors = pushRecent(state.recentColors, action.payload.toLowerCase());
    },
    addCustomColor(state, action: PayloadAction<string>) {
      const c = action.payload.toLowerCase();
      if (isHex(c) && !state.customColors.includes(c)) state.customColors.push(c);
    },
    removeCustomColor(state, action: PayloadAction<string>) {
      state.customColors = state.customColors.filter((c) => c !== action.payload.toLowerCase());
    },
    /** Reorder saved colours (Spec §3.2 "organise"). */
    moveCustomColor(state, action: PayloadAction<{ from: number; to: number }>) {
      const { from, to } = action.payload;
      if (from === to || from < 0 || to < 0 || from >= state.customColors.length || to >= state.customColors.length) return;
      const [c] = state.customColors.splice(from, 1);
      state.customColors.splice(to, 0, c);
    },
    setDefaultColor(state, action: PayloadAction<string | null>) {
      state.defaultColor = action.payload && isHex(action.payload) ? action.payload.toLowerCase() : null;
    },
    rememberToolStyle(state, action: PayloadAction<{ toolId: string; style: DrawingStyle }>) {
      state.toolStyles[action.payload.toolId] = action.payload.style;
    },
    /** Move a favourite one place left/up (-1) or right/down (+1); the bar shows them in this order. */
    moveFavorite(state, action: PayloadAction<{ id: string; dir: -1 | 1 }>) {
      const i = state.favorites.indexOf(action.payload.id);
      const j = i + action.payload.dir;
      if (i < 0 || j < 0 || j >= state.favorites.length) return;
      [state.favorites[i], state.favorites[j]] = [state.favorites[j], state.favorites[i]];
    },
    /** Show/hide or move the favourites bar. */
    setFavoritesBar(state, action: PayloadAction<Partial<FavoritesBarPrefs>>) {
      const next = { ...state.favoritesBar, ...action.payload };
      state.favoritesBar = { visible: !!next.visible, x: unitOr(next.x, state.favoritesBar.x), y: unitOr(next.y, state.favoritesBar.y) };
    },
    toggleFavorite(state, action: PayloadAction<string>) {
      state.favorites = state.favorites.includes(action.payload)
        ? state.favorites.filter((t) => t !== action.payload)
        : [...state.favorites, action.payload];
    },
    toolUsed(state, action: PayloadAction<string>) {
      state.recentTools = [action.payload, ...state.recentTools.filter((t) => t !== action.payload)].slice(0, 8);
    },
    saveTemplate: {
      reducer(state, action: PayloadAction<StyleTemplate>) {
        state.templates.push(action.payload);
      },
      prepare: (t: Omit<StyleTemplate, "id">) => ({ payload: { ...t, id: nanoid() } }),
    },
    deleteTemplate(state, action: PayloadAction<string>) {
      state.templates = state.templates.filter((t) => t.id !== action.payload);
    },
    setMagnet(state, action: PayloadAction<boolean>) {
      state.magnet = action.payload;
    },
    setKeepDrawing(state, action: PayloadAction<boolean>) {
      state.keepDrawing = action.payload;
    },
  },
});

export const {
  prefsLoaded, colorUsed, addCustomColor, removeCustomColor, moveCustomColor, setDefaultColor, rememberToolStyle,
  toggleFavorite, moveFavorite, setFavoritesBar, toolUsed, saveTemplate, deleteTemplate, setMagnet, setKeepDrawing,
} = slice.actions;
export default slice.reducer;
