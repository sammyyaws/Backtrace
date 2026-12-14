"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { PRICE_GRID_ROW, formatPrice } from "./PriceGrid";

/**
 * The price tag for a "last price" line whose height depends on layout (the hero headline wraps
 * differently on every screen). It measures where it sits inside its PriceGrid container and shows
 * the price the scale would read there, so the tag always agrees with the labels above and below.
 * Place it inside the PriceGrid's positioned parent, at the line's vertical position.
 */
export default function LastPriceTag({ top = 68400, step = 200 }: { top?: number; step?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [price, setPrice] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    const box = el?.closest<HTMLElement>("[data-price-grid-root]");
    if (!el || !box) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const y = r.top + r.height / 2 - box.getBoundingClientRect().top;
      setPrice(top - (y / PRICE_GRID_ROW) * step);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    return () => ro.disconnect();
  }, [top, step]);

  return (
    <span ref={ref} className="block translate-y-1/2 bg-sky-400 py-0.5 pr-2 text-right text-[11px] font-semibold tabular-nums text-[#06131c] max-sm:text-[9px]">
      {/* Invisible placeholder keeps the height until measured. */}
      {price === null ? <span className="invisible">0.00</span> : formatPrice(Math.round(price * 4) / 4)}
    </span>
  );
}
