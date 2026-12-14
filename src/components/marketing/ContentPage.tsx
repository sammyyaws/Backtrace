import type { ReactNode } from "react";

/**
 * Shared shell for text pages (about, contact, legal): a title, an optional lead and "last updated"
 * line, and a readable column with consistent typography for the blocks inside.
 */
export interface ContentBlock {
  heading?: string;
  paragraphs?: string[];
  list?: string[];
}

export default function ContentPage({ title, lead, updated, blocks, children }: {
  title: string;
  lead?: string;
  updated?: string;
  blocks?: ContentBlock[];
  children?: ReactNode;
}) {
  return (
    <article className="mx-auto max-w-3xl px-5 py-16 sm:py-24">
      <h1 className="text-balance text-4xl font-extrabold leading-[1.08] tracking-tight [font-stretch:120%] sm:text-5xl">{title}</h1>
      {lead && <p className="mt-5 text-pretty text-lg leading-relaxed text-slate-300">{lead}</p>}
      {updated && <p className="mt-3 text-sm text-muted">Last updated {updated}</p>}
      <div className="mt-12 space-y-10">
        {blocks?.map((b, i) => (
          <section key={b.heading ?? i}>
            {b.heading && <h2 className="text-xl font-bold tracking-tight [font-stretch:112%]">{b.heading}</h2>}
            {b.paragraphs?.map((p) => (
              <p key={p} className="mt-3 max-w-[68ch] text-pretty leading-relaxed text-slate-300">{p}</p>
            ))}
            {b.list && (
              <ul className="mt-3 list-disc space-y-1.5 pl-5 leading-relaxed text-slate-300 marker:text-sky-400">
                {b.list.map((l) => <li key={l}>{l}</li>)}
              </ul>
            )}
          </section>
        ))}
        {children}
      </div>
    </article>
  );
}
