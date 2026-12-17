"use client";

import clsx from "clsx";
import { useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";

interface Props {
  /** Height of the section below the handle, in pixels. */
  height: number;
  onCommit: (height: number) => void;
  /** Called while dragging, so the section follows the pointer. */
  onPreview: (height: number | null) => void;
  /** The element holding both sections: the lower one can't grow past it minus `minAbove`. */
  containerRef: RefObject<HTMLElement | null>;
  defaultHeight: number;
  min?: number;
  /** Room always left for the section above (e.g. the watchlist's rows). */
  minAbove?: number;
  label: string;
}

const KEY_STEP = 24;

/**
 * A horizontal drag handle between two stacked sections (the watchlist above, symbol details or the
 * add-symbol search below). Drag up to grow the lower section, down to give the list above more room.
 * Double-click resets; arrow keys work when it's focused.
 */
export default function HeightHandle({ height, onCommit, onPreview, containerRef, defaultHeight, min = 96, minAbove = 120, label }: Props) {
  const drag = useRef<{ startY: number; startHeight: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const last = useRef(height);

  const clamp = (h: number) => {
    const total = containerRef.current?.clientHeight ?? 0;
    const max = total > 0 ? Math.max(min, total - minAbove) : 2000;
    return Math.round(Math.min(max, Math.max(min, h)));
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { startY: e.clientY, startHeight: height };
    last.current = height;
    setDragging(true);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    // Moving up makes the lower section taller.
    last.current = clamp(drag.current.startHeight + drag.current.startY - e.clientY);
    onPreview(last.current);
  };
  const endDrag = () => {
    if (!drag.current) return;
    drag.current = null;
    setDragging(false);
    onCommit(last.current);
    onPreview(null);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? KEY_STEP * 4 : KEY_STEP;
    if (e.key === "ArrowUp") onCommit(clamp(height + step));
    else if (e.key === "ArrowDown") onCommit(clamp(height - step));
    else return;
    e.preventDefault();
  };

  return (
    <>
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label={label}
        aria-valuenow={height}
        tabIndex={0}
        title="Drag to resize · double-click to reset"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={() => onCommit(clamp(defaultHeight))}
        onKeyDown={onKeyDown}
        className={clsx(
          "relative z-10 -my-1 h-2 shrink-0 cursor-row-resize touch-none outline-none",
          "after:absolute after:inset-x-0 after:top-1/2 after:h-0.5 after:-translate-y-1/2 after:transition-colors",
          // A grip in the middle, so it reads as draggable.
          "before:absolute before:left-1/2 before:top-1/2 before:h-1 before:w-8 before:-translate-x-1/2 before:-translate-y-1/2 before:rounded-full before:bg-line",
          dragging ? "after:bg-accent" : "hover:after:bg-accent focus-visible:after:bg-accent",
        )}
      />
      {/* While dragging, keep the chart from taking the pointer and selecting text. */}
      {dragging && <div className="fixed inset-0 z-[5] cursor-row-resize select-none" />}
    </>
  );
}
