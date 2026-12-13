"use client";

import clsx from "clsx";
import { useLayoutEffect, useRef, useState } from "react";
import { MdClose, MdEdit } from "react-icons/md";
import { PiDotsSixVertical } from "react-icons/pi";
import { CATEGORY_ICONS } from "@/config/drawingTools";
import { getTool } from "@/lib/drawing/registry";
import type { AnyTool } from "@/lib/drawing/types";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { setFavoritesBar } from "@/store/slices/drawingPrefsSlice";
import { setActiveTool } from "@/store/slices/toolsSlice";
import { setToolMenu } from "@/store/slices/uiSlice";

/**
 * Favourites bar (Drawing Tools Spec §8 "favourite tools").
 *
 * A small floating bar over the chart with the tools the user starred in the tool picker, in the
 * order they arranged them there. One tap activates a tool; tapping the active tool again leaves it.
 *
 * - Drag it by the grip (mouse or touch). Its position is saved as a fraction of the free space in
 *   the chart area, so it stays inside the chart when the window resizes or the phone rotates.
 * - The pencil opens the picker's Favourites tab (star, unstar and reorder there).
 * - × hides the bar; the star button in the left toolbar shows it again.
 * - It only appears when there is at least one favourite.
 *
 * Mounted next to the other chart overlays (outside the chart canvas), so its clicks never reach the
 * drawing controller and never start a drawing or pan the chart.
 */
export default function FavoritesBar() {
  const dispatch = useAppDispatch();
  const favorites = useAppSelector((s) => s.drawingPrefs.favorites);
  const bar = useAppSelector((s) => s.drawingPrefs.favoritesBar);
  const loaded = useAppSelector((s) => s.drawingPrefs.loaded);
  const activeToolId = useAppSelector((s) => s.tools.activeToolId);
  const ref = useRef<HTMLDivElement>(null);
  /** Pixel position while dragging (null = use the saved fractions). */
  const [drag, setDrag] = useState<{ left: number; top: number } | null>(null);
  /** Free space for the bar inside its container: container size minus bar size. */
  const [room, setRoom] = useState({ w: 0, h: 0 });

  const tools = favorites.map((id) => getTool(id)).filter((t): t is AnyTool => !!t);
  const shown = loaded && bar.visible && tools.length > 0;

  // Track the free space so the saved fractions map to pixels (and the bar stays inside the chart).
  useLayoutEffect(() => {
    const el = ref.current;
    const parent = el?.offsetParent as HTMLElement | null;
    if (!el || !parent) return;
    const measure = () => setRoom({ w: Math.max(0, parent.clientWidth - el.offsetWidth), h: Math.max(0, parent.clientHeight - el.offsetHeight) });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(parent);
    ro.observe(el);
    return () => ro.disconnect();
  }, [shown]);

  if (!shown) return null;

  const left = drag?.left ?? bar.x * room.w;
  const top = drag?.top ?? bar.y * room.h;

  /** Drag by the grip. Pointer capture keeps the drag going even if the pointer leaves the grip. */
  const onGripDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const start = { x: e.clientX, y: e.clientY, left, top };
    const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));
    let last = { left, top };
    const move = (ev: PointerEvent) => {
      last = { left: clamp(start.left + ev.clientX - start.x, room.w), top: clamp(start.top + ev.clientY - start.y, room.h) };
      setDrag(last);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      // Save as fractions of the free space (0..1).
      dispatch(setFavoritesBar({ x: room.w ? last.left / room.w : 0, y: room.h ? last.top / room.h : 0 }));
      setDrag(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label="Favourite drawing tools"
      style={{ left, top }}
      className={clsx(
        "absolute z-20 flex max-w-[calc(100%-1rem)] items-center gap-0.5 rounded-md border border-line bg-raised/95 p-0.5 shadow-lg backdrop-blur",
        drag && "cursor-grabbing select-none",
      )}
    >
      <div
        role="separator"
        aria-label="Drag to move the favourites bar"
        title="Drag to move"
        onPointerDown={onGripDown}
        className="flex h-8 w-5 shrink-0 cursor-grab touch-none items-center justify-center text-muted hover:text-fg"
      >
        <PiDotsSixVertical size={16} />
      </div>
      <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto">
        {tools.map((t) => {
          const Icon = CATEGORY_ICONS[t.category];
          const active = activeToolId === t.id;
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={active}
              title={t.shortcut ? `${t.name} (${t.shortcut})` : t.name}
              onClick={() => dispatch(setActiveTool(active ? null : t.id))}
              className={clsx(
                "flex h-8 shrink-0 items-center gap-1.5 rounded px-2 text-xs",
                active ? "bg-accent/15 text-accent" : "text-fg hover:bg-hover",
              )}
            >
              <Icon size={15} className={active ? "text-accent" : "text-muted"} />
              <span className="max-w-[7rem] truncate max-md:max-w-[4.5rem]">{t.name}</span>
            </button>
          );
        })}
      </div>
      <span className="mx-0.5 h-5 w-px shrink-0 bg-line" aria-hidden />
      <button type="button" title="Edit favourites" aria-label="Edit favourites" onClick={() => dispatch(setToolMenu("favorites"))} className="flex h-8 w-7 shrink-0 items-center justify-center rounded text-muted hover:bg-hover hover:text-fg">
        <MdEdit size={15} />
      </button>
      <button type="button" title="Hide favourites bar" aria-label="Hide favourites bar" onClick={() => dispatch(setFavoritesBar({ visible: false }))} className="flex h-8 w-7 shrink-0 items-center justify-center rounded text-muted hover:bg-hover hover:text-fg">
        <MdClose size={15} />
      </button>
    </div>
  );
}
