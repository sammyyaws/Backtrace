import clsx from "clsx";
import type { ReactNode } from "react";

/**
 * A titled block with a short description, a list of points and an optional visual (Homepage SRS
 * §15 "FeatureCard"). Used for the customisation groups and anywhere a compact feature summary fits.
 * `visual` lets each card show something specific to its topic instead of identical boxes.
 */
export default function FeatureCard({ title, description, items, visual, className, as: Tag = "h3" }: {
  title: string;
  description?: string;
  items?: string[];
  visual?: ReactNode;
  className?: string;
  as?: "h3" | "h4";
}) {
  return (
    <article className={clsx("flex flex-col rounded-lg border border-line bg-panel p-6", className)}>
      {visual && <div className="mb-5">{visual}</div>}
      <Tag className="text-xl font-bold tracking-tight [font-stretch:112%]">{title}</Tag>
      {description && <p className="mt-1 text-muted">{description}</p>}
      {items && items.length > 0 && (
        <ul className="mt-4 space-y-2 text-[15px]">
          {items.map((item) => (
            <li key={item} className="flex gap-3">
              <CandleBullet />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

/** List bullet drawn as a tiny rising candle. */
export function CandleBullet({ className }: { className?: string }) {
  return (
    <svg width="8" height="18" viewBox="0 0 8 18" aria-hidden className={clsx("mt-0.5 shrink-0", className)}>
      <line x1="4" y1="2" x2="4" y2="16" stroke="var(--color-up)" strokeWidth="1" />
      <rect x="1.5" y="5" width="5" height="8" rx="0.5" fill="var(--color-up)" />
    </svg>
  );
}
