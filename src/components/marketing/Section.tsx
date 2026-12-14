import clsx from "clsx";
import type { ReactNode } from "react";

/**
 * Page section wrapper: consistent width, side padding and vertical rhythm for every homepage
 * section. `id` is the anchor the navigation scrolls to; `labelledBy` names the section for screen
 * readers (point it at the section's heading id).
 */
export default function Section({ id, labelledBy, children, className, inner }: {
  id?: string;
  labelledBy?: string;
  children: ReactNode;
  className?: string;
  inner?: string;
}) {
  return (
    <section id={id} aria-labelledby={labelledBy} className={clsx("scroll-mt-16 py-20 sm:py-28", className)}>
      <div className={clsx("mx-auto max-w-6xl px-5", inner)}>{children}</div>
    </section>
  );
}
