"use client";

import clsx from "clsx";
import { useRef, useState } from "react";
import { SHOWCASE } from "@/content/home";
import ProductImage from "../ProductImage";
import Section from "../Section";
import SectionHeading from "../SectionHeading";

/**
 * Product interface preview (Homepage SRS §9): five real screenshots behind accessible tabs
 * (arrow keys move between tabs, Home/End jump to the ends). Only the selected image is rendered,
 * and images load lazily, so the others cost nothing until chosen.
 */
export default function ProductShowcase() {
  const [active, setActive] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const select = (i: number) => {
    const n = (i + SHOWCASE.length) % SHOWCASE.length;
    setActive(n);
    tabs.current[n]?.focus();
  };
  const item = SHOWCASE[active];

  return (
    <Section id="product" labelledBy="product-title">
      <SectionHeading id="product-title" title="See the real thing" description="Screenshots of Backtrace as it works today." />
      <div role="tablist" aria-label="Product screenshots" className="mt-10 flex gap-1 overflow-x-auto border-b border-white/10">
        {SHOWCASE.map((s, i) => (
          <button
            key={s.id}
            ref={(el) => {
              tabs.current[i] = el;
            }}
            role="tab"
            id={`tab-${s.id}`}
            aria-selected={i === active}
            aria-controls={`panel-${s.id}`}
            tabIndex={i === active ? 0 : -1}
            onClick={() => setActive(i)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") select(active + 1);
              else if (e.key === "ArrowLeft") select(active - 1);
              else if (e.key === "Home") select(0);
              else if (e.key === "End") select(SHOWCASE.length - 1);
            }}
            className={clsx(
              "-mb-px shrink-0 border-b-2 px-4 py-3 text-[15px] font-medium focus-visible:outline-2 focus-visible:outline-sky-400",
              i === active ? "border-sky-400 text-fg" : "border-transparent text-muted hover:text-fg",
            )}
          >
            {s.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${item.id}`} aria-labelledby={`tab-${item.id}`} className="mt-8">
        <ProductImage key={item.id} shot={item.shot} sizes="(min-width: 1152px) 1152px, 100vw" />
        <p className="mt-4 text-muted">{item.caption}</p>
      </div>
    </Section>
  );
}
