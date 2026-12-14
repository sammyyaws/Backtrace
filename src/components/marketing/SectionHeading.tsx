import clsx from "clsx";
import type { ReactNode } from "react";

/**
 * Section title and optional lead paragraph (Homepage SRS §15 "SectionHeading").
 * `as` keeps the heading outline correct: one h1 on the page (the hero), h2 for sections.
 */
export default function SectionHeading({ title, description, as: Tag = "h2", id, className, children }: {
  title: string;
  description?: string;
  as?: "h1" | "h2" | "h3";
  id?: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={clsx("max-w-3xl", className)}>
      <Tag id={id} className="text-balance text-3xl font-extrabold leading-[1.1] tracking-tight [font-stretch:118%] sm:text-4xl">
        {title}
      </Tag>
      {description && <p className="mt-4 max-w-[62ch] text-pretty text-lg leading-relaxed text-muted">{description}</p>}
      {children}
    </div>
  );
}
