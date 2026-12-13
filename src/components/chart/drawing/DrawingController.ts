import { nanoid } from "@reduxjs/toolkit";
import { dist } from "@/lib/drawing/geometry";
import { completeAnchors, getTool, minAnchors, padDraft, TOOLS } from "@/lib/drawing/registry";
import { hitShapes, shapesIntersectRect } from "@/lib/drawing/shapes";
import { newDrawingStyle } from "@/lib/drawing/style";
import type { Anchor, Drawing, Point, Rect } from "@/lib/drawing/types";
import {
  addDrawing, beginTransaction, copySelection, duplicateSelection, endTransaction, paste, redo, removeDrawings, selectAll,
  setAnchors, setSelection, toggleSelection, undo, updateDrawing,
} from "@/store/slices/drawingsSlice";
import { toolUsed } from "@/store/slices/drawingPrefsSlice";
import { setActiveTool } from "@/store/slices/toolsSlice";
import { setDrawingDialogOpen } from "@/store/slices/uiSlice";
import { onDrawingCommand } from "./commands";
import type { DrawingEngine } from "./DrawingEngine";

/**
 * Pointer and keyboard interaction for drawings (Drawing Tools Spec §3, §5, §6).
 *
 * Why it is not just React handlers: the chart library listens for mouse/touch events on its own
 * elements to pan and zoom. When a gesture belongs to a drawing (creating, dragging a handle,
 * moving, erasing, marquee) we intercept the event in the CAPTURE phase on the container and stop it
 * before the chart sees it, so the chart doesn't pan under the user's finger. Gestures that are
 * not ours (empty-space drag) pass through untouched, so normal chart panning/zooming still works.
 *
 * A gesture is one pointer press -> release. Multi-click creation spans several gestures and is
 * tracked in `creating`.
 */

const TOUCH_TOLERANCE = 14;
const MOUSE_TOLERANCE = 7;
const DRAG_THRESHOLD = 5;
/** Don't show endpoint handles for drawings with many anchors (brush strokes). */
const MAX_HANDLES = 30;

type Gesture =
  | { kind: "create"; mode: "first" | "provisional" | "free"; down: Point; dragged: boolean }
  | { kind: "handle"; id: string; index: number; original: Anchor[]; started: boolean; down: Point }
  | { kind: "move"; ids: string[]; original: Record<string, Anchor[]>; down: Point; started: boolean; toggleOnUp: string | null }
  | { kind: "marquee"; down: Point; additive: boolean }
  | { kind: "empty"; down: Point; moved: boolean };

interface Creating {
  toolId: string;
  anchors: Anchor[];
}

export class DrawingController {
  private creating: Creating | null = null;
  private gesture: Gesture | null = null;
  private pointers = new Set<number>();
  private swallow = false;
  private touch = false;
  private lastCursor: Point | null = null;

  constructor(private readonly engine: DrawingEngine, private readonly el: HTMLElement) {}

  private get store() {
    return this.engine.store;
  }
  private get state() {
    return this.engine.store.getState();
  }
  private get tolerance() {
    return this.touch ? TOUCH_TOLERANCE : MOUSE_TOLERANCE;
  }

  /* ---------------------------------------------------------------- lifecycle */

  start() {
    const el = this.el;
    el.addEventListener("pointerdown", this.onPointerDown, { capture: true });
    el.addEventListener("pointermove", this.onHover);
    el.addEventListener("pointerleave", this.onLeave);
    el.addEventListener("dblclick", this.onDoubleClick, { capture: true });
    // Compatibility events that would still reach the chart after we claim a pointer.
    el.addEventListener("touchstart", this.onCompat, { capture: true, passive: false });
    el.addEventListener("mousedown", this.onCompat, { capture: true });
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("pointerup", this.onPointerUp);
    window.addEventListener("pointercancel", this.onPointerCancel);
    window.addEventListener("pointermove", this.onWindowMove);
    const offStore = this.store.subscribe(this.onStore);
    const offCommands = onDrawingCommand((c) => {
      if (c === "finish") this.finish();
      else if (c === "cancel") this.cancelCreation();
      else if (c === "duplicate" && this.state.drawings.selectedIds.length) this.store.dispatch(duplicateSelection(this.pasteOffset()));
      else if (c === "paste" && this.state.drawings.clipboard.length) this.store.dispatch(paste({ instrumentId: this.state.chart.instrumentId, ...this.pasteOffset() }));
    });
    this.unsub = () => {
      offStore();
      offCommands();
    };
  }

  private unsub: (() => void) | null = null;

  stop() {
    const el = this.el;
    el.removeEventListener("pointerdown", this.onPointerDown, { capture: true });
    el.removeEventListener("pointermove", this.onHover);
    el.removeEventListener("pointerleave", this.onLeave);
    el.removeEventListener("dblclick", this.onDoubleClick, { capture: true });
    el.removeEventListener("touchstart", this.onCompat, { capture: true });
    el.removeEventListener("mousedown", this.onCompat, { capture: true });
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("pointerup", this.onPointerUp);
    window.removeEventListener("pointercancel", this.onPointerCancel);
    window.removeEventListener("pointermove", this.onWindowMove);
    this.unsub?.();
    this.cancelCreation();
  }

  /** Leaving drawing mode (toolbar, Esc, other tool) abandons a half-made drawing. */
  private onStore = () => {
    const s = this.state;
    if (this.creating && s.tools.activeToolId !== this.creating.toolId) this.cancelCreation();
    this.updateCursor();
  };

  /* ---------------------------------------------------------------- helpers */

  private local(e: { clientX: number; clientY: number }): Point {
    const r = this.el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private inView(p: Point) {
    const v = this.engine.view();
    return p.x >= v.x0 && p.x <= v.x1 && p.y >= v.y0 && p.y <= v.y1;
  }

  private anchor(p: Point): Anchor | null {
    return this.engine.anchorAt(p, this.state.drawingPrefs.magnet);
  }

  /** Top-most visible drawing under the point. */
  private hit(p: Point): string | null {
    const list = this.engine.visibleDrawings();
    for (let i = list.length - 1; i >= 0; i--) {
      if (hitShapes(this.engine.shapesOf(list[i].id), p, this.tolerance)) return list[i].id;
    }
    return null;
  }

  /** Handle of the single selected drawing under the point. */
  private hitHandle(p: Point): { id: string; index: number } | null {
    const s = this.state.drawings;
    if (s.selectedIds.length !== 1) return null;
    const d = s.byId[s.selectedIds[0]];
    if (!d || d.locked || !d.visible || d.instrumentId !== this.state.chart.instrumentId || d.anchors.length > MAX_HANDLES) return null;
    const r = this.touch ? 18 : 9;
    for (let i = 0; i < d.anchors.length; i++) {
      const hp = this.engine.pointOf(d.anchors[i]);
      if (Number.isFinite(hp.x) && dist(hp, p) <= r) return { id: d.id, index: i };
    }
    return null;
  }

  private claim(e: Event) {
    e.preventDefault();
    e.stopPropagation();
    this.swallow = true;
  }

  private onCompat = (e: Event) => {
    if (!this.swallow) return;
    e.preventDefault();
    e.stopPropagation();
  };

  private updateCursor() {
    const s = this.state;
    let cursor = "";
    if (s.tools.activeToolId) cursor = "crosshair";
    else if (s.tools.pointerMode === "eraser") cursor = this.engine.hoverId ? "pointer" : "default";
    else if (this.engine.hoverId) cursor = "pointer";
    if (this.el.dataset.drawCursor !== cursor) {
      if (cursor) this.el.dataset.drawCursor = cursor;
      else delete this.el.dataset.drawCursor;
    }
  }

  /* ---------------------------------------------------------------- pointer events */

  private onPointerDown = (e: PointerEvent) => {
    this.pointers.add(e.pointerId);
    this.touch = e.pointerType === "touch";
    // A second finger means pinch-zoom: abandon any drawing gesture and let the chart handle it.
    if (this.pointers.size > 1) {
      this.abortGesture();
      return;
    }
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const p = this.local(e);
    if (!this.inView(p)) return;
    // Down events don't fire hover, so refresh what's under the pointer.
    const s = this.state;
    const toolId = s.tools.activeToolId;

    if (toolId && getTool(toolId)) {
      this.claim(e);
      this.beginCreate(toolId, p);
      return;
    }

    const mode = s.tools.pointerMode;
    const handle = this.hitHandle(p);
    const id = handle ? handle.id : this.hit(p);

    if (mode === "eraser") {
      if (id) {
        this.claim(e);
        this.store.dispatch(removeDrawings([id]));
        this.engine.hoverId = null;
      }
      return;
    }

    if (handle) {
      this.claim(e);
      const d = s.drawings.byId[handle.id];
      this.gesture = { kind: "handle", id: handle.id, index: handle.index, original: d.anchors, started: false, down: p };
      this.engine.activeHandle = handle;
      this.engine.update();
      return;
    }

    if (id) {
      this.claim(e);
      const additive = e.shiftKey || e.ctrlKey || e.metaKey;
      const selected = s.drawings.selectedIds.includes(id);
      let toggleOnUp: string | null = null;
      if (additive) {
        if (selected) toggleOnUp = id; // decide on release: a drag keeps it selected
        else this.store.dispatch(toggleSelection(id));
      } else if (!selected) {
        this.store.dispatch(setSelection([id]));
      }
      const ids = this.state.drawings.selectedIds.filter((x) => !this.state.drawings.byId[x]?.locked);
      const original: Record<string, Anchor[]> = {};
      for (const x of ids) original[x] = this.state.drawings.byId[x].anchors;
      this.gesture = { kind: "move", ids, original, down: p, started: false, toggleOnUp };
      return;
    }

    if (mode === "select") {
      this.claim(e);
      this.gesture = { kind: "marquee", down: p, additive: e.shiftKey || e.ctrlKey || e.metaKey };
      return;
    }

    // Empty space: let the chart pan, but remember so a plain tap deselects.
    this.gesture = { kind: "empty", down: p, moved: false };
  };

  private onWindowMove = (e: PointerEvent) => {
    const g = this.gesture;
    if (!g || !this.pointers.has(e.pointerId)) return;
    this.onGestureMove(g, this.local(e));
  };

  private onGestureMove(g: Gesture, p: Point) {
    const moved = dist(g.down, p) > DRAG_THRESHOLD;
    switch (g.kind) {
      case "empty":
        if (moved) g.moved = true;
        return;
      case "create":
        this.moveCreate(g, p, moved);
        return;
      case "handle": {
        if (!g.started) {
          if (!moved) return;
          g.started = true;
          this.store.dispatch(beginTransaction("Edit drawing"));
        }
        const a = this.anchor(p);
        const tool = getTool(this.state.drawings.byId[g.id]?.tool ?? "");
        if (!a) return;
        let anchors = g.original.map((x, i) => (i === g.index ? a : x));
        if (tool?.normalize) anchors = tool.normalize(anchors, g.index);
        this.store.dispatch(updateDrawing({ id: g.id, patch: { anchors } }));
        return;
      }
      case "move": {
        if (!g.started) {
          if (!moved || g.ids.length === 0) return;
          g.started = true;
          this.store.dispatch(beginTransaction("Move"));
        }
        // Move in PIXEL space so the shape keeps its look on log scales and across uneven candle spacing.
        const dx = p.x - g.down.x, dy = p.y - g.down.y;
        const next: Record<string, Anchor[]> = {};
        for (const id of g.ids) {
          const moved2 = g.original[id].map((a) => {
            const pt = this.engine.pointOf(a);
            return this.engine.anchorAt({ x: pt.x + dx, y: pt.y + dy }, false);
          });
          if (moved2.every(Boolean)) next[id] = moved2 as Anchor[];
        }
        this.store.dispatch(setAnchors({ anchors: next, label: "Move" }));
        return;
      }
      case "marquee":
        this.engine.marquee = { x0: g.down.x, y0: g.down.y, x1: p.x, y1: p.y };
        this.engine.update();
        return;
    }
  }

  private onPointerUp = (e: PointerEvent) => {
    const wasTracked = this.pointers.delete(e.pointerId);
    const g = this.gesture;
    if (!g || !wasTracked) {
      if (this.pointers.size === 0) this.swallow = false;
      return;
    }
    const p = this.local(e);
    this.gesture = null;
    this.engine.activeHandle = null;

    switch (g.kind) {
      case "create":
        this.endCreate(g, p);
        break;
      case "handle":
        if (g.started) this.store.dispatch(endTransaction());
        this.engine.update();
        break;
      case "move":
        if (g.started) this.store.dispatch(endTransaction());
        else if (g.toggleOnUp) this.store.dispatch(toggleSelection(g.toggleOnUp));
        break;
      case "marquee": {
        const rect: Rect = { x0: Math.min(g.down.x, p.x), y0: Math.min(g.down.y, p.y), x1: Math.max(g.down.x, p.x), y1: Math.max(g.down.y, p.y) };
        this.engine.marquee = null;
        const ids = this.engine.visibleDrawings().filter((d) => shapesIntersectRect(this.engine.shapesOf(d.id), rect)).map((d) => d.id);
        const current = g.additive ? this.state.drawings.selectedIds : [];
        this.store.dispatch(setSelection([...new Set([...current, ...ids])]));
        this.engine.update();
        break;
      }
      case "empty":
        // A tap on empty chart clears the selection (a pan does not).
        if (!g.moved && this.state.drawings.selectedIds.length > 0) this.store.dispatch(setSelection([]));
        break;
    }
    if (this.pointers.size === 0) this.swallow = false;
  };

  private onPointerCancel = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
    this.abortGesture();
    if (this.pointers.size === 0) this.swallow = false;
  };

  /** Drop the current gesture, undoing nothing already committed. */
  private abortGesture() {
    const g = this.gesture;
    this.gesture = null;
    this.engine.activeHandle = null;
    this.engine.marquee = null;
    if (g && (g.kind === "handle" || g.kind === "move") && g.started) this.store.dispatch(endTransaction());
    if (g?.kind === "create" && g.mode !== "first") this.creating?.anchors.pop();
    this.engine.update();
  }

  private onHover = (e: PointerEvent) => {
    this.touch = e.pointerType === "touch";
    if (this.gesture) return;
    const p = this.local(e);
    this.lastCursor = p;
    if (this.creating) {
      this.refreshPreview(p);
      return;
    }
    const s = this.state;
    if (s.tools.activeToolId) {
      this.refreshPreview(p);
      return;
    }
    const id = this.inView(p) ? (this.hitHandle(p)?.id ?? this.hit(p)) : null;
    if (id !== this.engine.hoverId) {
      this.engine.hoverId = id;
      this.engine.update();
      this.updateCursor();
    }
  };

  private onLeave = () => {
    this.lastCursor = null;
    if (this.engine.hoverId || (this.engine.preview && !this.gesture)) {
      this.engine.hoverId = null;
      if (!this.gesture) this.engine.preview = null;
      this.engine.update();
    }
  };

  private onDoubleClick = (e: MouseEvent) => {
    if (this.state.tools.activeToolId) return;
    const p = this.local(e);
    const id = this.hit(p);
    if (id) {
      this.store.dispatch(setSelection([id]));
      this.store.dispatch(setDrawingDialogOpen(true));
    }
  };

  /* ---------------------------------------------------------------- creation */

  private beginCreate(toolId: string, p: Point) {
    const tool = getTool(toolId)!;
    const a = this.anchor(p);
    if (!a) return;
    if (!this.creating || this.creating.toolId !== toolId) this.creating = { toolId, anchors: [] };
    const c = this.creating;
    this.store.dispatch(setSelection([]));

    if (tool.creation.kind === "freehand") {
      c.anchors = [a];
      this.gesture = { kind: "create", mode: "free", down: p, dragged: false };
      this.refreshPreview(p);
      return;
    }

    // Multi-point tool: clicking again on the last point (double-click / double-tap) finishes it.
    if (tool.creation.kind === "multi" && c.anchors.length >= minAnchors(tool)) {
      const last = this.engine.pointOf(c.anchors[c.anchors.length - 1]);
      if (dist(last, p) < (this.touch ? 18 : 8)) {
        this.finish();
        return;
      }
    }

    const needsMany = tool.creation.kind === "multi" || (tool.creation.kind === "points" && tool.creation.count > 1);
    if (c.anchors.length === 0 && needsMany) {
      // First press: fix the start point. Dragging from here defines the second point (press-drag-release).
      c.anchors = [a];
      this.gesture = { kind: "create", mode: "first", down: p, dragged: false };
    } else {
      // Later presses (or single-point tools): the point follows the pointer until it is released.
      c.anchors = [...c.anchors, a];
      this.gesture = { kind: "create", mode: "provisional", down: p, dragged: false };
    }
    this.refreshPreview(p);
  }

  private moveCreate(g: Extract<Gesture, { kind: "create" }>, p: Point, moved: boolean) {
    const c = this.creating;
    if (!c) return;
    const a = this.anchor(p);
    if (!a) return;
    if (moved) g.dragged = true;
    if (g.mode === "free") {
      const last = this.engine.pointOf(c.anchors[c.anchors.length - 1]);
      // Thin the stroke on screen: a point every few pixels is plenty and keeps drawings small.
      if (dist(last, p) >= 3 && c.anchors.length < 2000) c.anchors = [...c.anchors, a];
    } else if (g.mode === "provisional") {
      c.anchors = [...c.anchors.slice(0, -1), a];
    }
    this.refreshPreview(p);
  }

  private endCreate(g: Extract<Gesture, { kind: "create" }>, p: Point) {
    const c = this.creating;
    if (!c) return;
    const tool = getTool(c.toolId);
    if (!tool) return this.cancelCreation();

    if (g.mode === "free") {
      if (c.anchors.length < 2) return this.cancelCreation();
      this.finish();
      return;
    }

    if (g.mode === "first" && g.dragged) {
      const a = this.anchor(p);
      if (a) c.anchors = [...c.anchors, a];
    }
    // "provisional" anchors are already in place.

    if (tool.creation.kind === "points" && c.anchors.length >= tool.creation.count) {
      this.finish();
      return;
    }
    this.refreshPreview(p);
  }

  /** Create the drawing from the placed anchors. */
  finish() {
    const c = this.creating;
    if (!c) return;
    const tool = getTool(c.toolId);
    this.creating = null;
    this.engine.preview = null;
    if (!tool || c.anchors.length < minAnchors(tool)) {
      this.engine.update();
      return;
    }
    const s = this.state;
    const now = Date.now();
    const drawing: Drawing = {
      id: nanoid(),
      tool: tool.id,
      name: tool.name,
      instrumentId: s.chart.instrumentId,
      anchors: completeAnchors(tool, c.anchors),
      style: newDrawingStyle(tool.defaultStyle, s.drawingPrefs.defaultColor, s.drawingPrefs.toolStyles[tool.id]),
      props: tool.sanitizeProps(tool.defaultProps) as Record<string, unknown>,
      visible: true,
      locked: false,
      createdAt: now,
      updatedAt: now,
    };
    this.store.dispatch(addDrawing(drawing));
    this.store.dispatch(toolUsed(tool.id));
    if (!s.drawingPrefs.keepDrawing) this.store.dispatch(setActiveTool(null));
    this.engine.update();
  }

  cancelCreation() {
    this.creating = null;
    this.engine.preview = null;
    this.engine.update();
  }

  /** Live preview: placed anchors plus the cursor standing in for the ones still to come. */
  private refreshPreview(p: Point) {
    const toolId = this.creating?.toolId ?? this.state.tools.activeToolId;
    const tool = toolId ? getTool(toolId) : undefined;
    if (!tool || !toolId) {
      this.engine.preview = null;
      return this.engine.update();
    }
    const placed = this.creating?.anchors ?? [];
    const cursor = this.inView(p) ? this.anchor(p) : null;
    const isProvisional = this.gesture?.kind === "create" && this.gesture.mode !== "first";
    // While dragging a provisional point the cursor IS that point (already in `placed`).
    if (!cursor || (placed.length === 0 && tool.creation.kind !== "points") || (placed.length === 0 && tool.creation.kind === "points" && tool.creation.count > 1)) {
      this.engine.preview = placed.length > 0 && !isProvisional && cursor ? this.previewOf(tool.id, placed, cursor) : null;
      return this.engine.update();
    }
    this.engine.preview = this.previewOf(tool.id, placed, cursor);
    this.engine.update();
  }

  private previewOf(toolId: string, placed: Anchor[], cursor: Anchor) {
    const tool = getTool(toolId)!;
    const s = this.state;
    const anchors = completeAnchors(tool, padDraft(tool, placed, cursor));
    return {
      toolId,
      anchors,
      style: newDrawingStyle(tool.defaultStyle, s.drawingPrefs.defaultColor, s.drawingPrefs.toolStyles[toolId]),
      props: tool.sanitizeProps(tool.defaultProps) as Record<string, unknown>,
    };
  }

  /* ---------------------------------------------------------------- keyboard */

  private onKeyDown = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
    const s = this.state;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();

    if (e.key === "Escape") {
      if (this.creating) this.cancelCreation();
      else if (s.tools.activeToolId) this.store.dispatch(setActiveTool(null));
      else if (s.drawings.selectedIds.length) this.store.dispatch(setSelection([]));
      return;
    }
    if (e.key === "Enter" && this.creating) {
      e.preventDefault();
      this.finish();
      return;
    }
    if (e.key === "Backspace" && this.creating && this.creating.anchors.length > 0) {
      e.preventDefault();
      this.creating.anchors = this.creating.anchors.slice(0, -1);
      if (this.lastCursor) this.refreshPreview(this.lastCursor);
      return;
    }
    if ((e.key === "Delete" || e.key === "Backspace") && s.drawings.selectedIds.length) {
      e.preventDefault();
      this.store.dispatch(removeDrawings(s.drawings.selectedIds));
      return;
    }
    if (mod && key === "z") {
      e.preventDefault();
      this.store.dispatch(e.shiftKey ? redo() : undo());
      return;
    }
    if (mod && key === "y") {
      e.preventDefault();
      this.store.dispatch(redo());
      return;
    }
    if (mod && key === "c" && s.drawings.selectedIds.length) {
      this.store.dispatch(copySelection());
      return;
    }
    if (mod && key === "v" && s.drawings.clipboard.length) {
      e.preventDefault();
      this.store.dispatch(paste({ instrumentId: s.chart.instrumentId, ...this.pasteOffset() }));
      return;
    }
    if (mod && key === "d" && s.drawings.selectedIds.length) {
      e.preventDefault();
      this.store.dispatch(duplicateSelection(this.pasteOffset()));
      return;
    }
    if (mod && key === "a") {
      if (this.engine.visibleDrawings().length === 0) return;
      e.preventDefault();
      this.store.dispatch(selectAll(s.chart.instrumentId));
      return;
    }
    if (e.altKey && !mod) {
      const tool = TOOLS.find((x) => x.shortcut && x.shortcut.startsWith("Alt+") && e.code === `Key${x.shortcut.slice(4).toUpperCase()}`);
      if (tool) {
        e.preventDefault();
        this.store.dispatch(setActiveTool(tool.id));
      }
    }
  };

  /** Where pasted/duplicated drawings go: a little to the right and below, so copies don't hide the originals. */
  private pasteOffset() {
    const interval = this.engine.candles.axis.interval;
    const m = this.engine.mapper;
    const dPrice = m.price(120) - m.price(100);
    return { dTime: interval * 3, dPrice: Number.isFinite(dPrice) ? dPrice : 0 };
  }
}
