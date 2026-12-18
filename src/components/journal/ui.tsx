"use client";

import clsx from "clsx";
import { useEffect, useRef, type ReactNode } from "react";
import { MdClose, MdFormatBold, MdFormatItalic, MdFormatListBulleted, MdFormatListNumbered, MdLink, MdStar, MdStarBorder, MdTitle } from "react-icons/md";

export const input = "h-8 w-full rounded border border-line bg-surface px-2 text-sm text-fg disabled:opacity-50";
export const area = "w-full rounded border border-line bg-surface p-2 text-sm text-fg disabled:opacity-50";
export const button = "shrink-0 whitespace-nowrap rounded border border-line px-2.5 py-1 text-xs text-fg hover:bg-hover disabled:opacity-40";
export const primary = "shrink-0 whitespace-nowrap rounded bg-accent px-3 py-1.5 text-xs font-medium text-on-accent hover:opacity-90 disabled:opacity-50";

export function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={clsx("flex flex-col gap-1 text-[11px] text-muted", className)}>
      {label}
      {children}
    </label>
  );
}

export function Section({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 rounded-md border border-line p-3">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-semibold text-fg">{title}</h3>
        <div className="ml-auto flex items-center gap-2">{actions}</div>
      </div>
      {children}
    </section>
  );
}

/** A dialog over everything: Escape or the close button shuts it. */
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    box.current?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-overlay p-3 md:p-8" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={clsx("w-full rounded-lg border border-line bg-panel text-fg shadow-2xl outline-none", wide ? "max-w-5xl" : "max-w-xl")}
      >
        <div className="flex items-center border-b border-line px-4 py-2.5">
          <h2 className="truncate text-sm font-semibold">{title}</h2>
          <button type="button" aria-label="Close" onClick={onClose} className="ml-auto rounded p-1 text-muted hover:bg-hover hover:text-fg">
            <MdClose size={18} />
          </button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

export function Stars({ value, onChange, label, disabled }: { value: number | null; onChange: (v: number | null) => void; label: string; disabled?: boolean }) {
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="w-28 shrink-0 text-muted">{label}</span>
      <span role="radiogroup" aria-label={label} className="flex">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} of 5`}
            disabled={disabled}
            onClick={() => onChange(value === n ? null : n)}
            className={clsx("p-0.5", value !== null && n <= value ? "text-warning" : "text-subtle hover:text-muted")}
          >
            {value !== null && n <= value ? <MdStar size={18} /> : <MdStarBorder size={18} />}
          </button>
        ))}
      </span>
    </div>
  );
}

export function YesNo({ value, onChange, label }: { value: boolean | null; onChange: (v: boolean | null) => void; label: string }) {
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="shrink-0 text-muted sm:w-40">{label}</span>
      {([true, false] as const).map((v) => (
        <button
          key={String(v)}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(value === v ? null : v)}
          className={clsx("rounded border px-2 py-0.5", value === v ? "border-accent bg-accent text-on-accent" : "border-line text-muted hover:bg-hover")}
        >
          {v ? "Yes" : "No"}
        </button>
      ))}
    </div>
  );
}

export function Tabs<T extends string>({ tabs, active, onChange }: { tabs: { id: T; label: string }[]; active: T; onChange: (t: T) => void }) {
  return (
    <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-line [scrollbar-width:none]">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          type="button"
          aria-selected={active === t.id}
          onClick={() => onChange(t.id)}
          className={clsx("h-9 shrink-0 border-b-2 px-3 text-sm", active === t.id ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg")}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-muted">{children}</p>;
}

// ------------------------------------------------------------------ Markdown

/** Inline Markdown: **bold**, *italic*, `code`, [links](https://...). Text only, never HTML. */
function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\((https?:\/\/[^\s)]+)\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    const k = `${key}-${i++}`;
    if (t.startsWith("**")) out.push(<strong key={k}>{t.slice(2, -2)}</strong>);
    else if (t.startsWith("`")) out.push(<code key={k} className="rounded bg-sunken px-1">{t.slice(1, -1)}</code>);
    else if (t.startsWith("[")) {
      const label = t.slice(1, t.indexOf("]"));
      out.push(
        <a key={k} href={m[2]} target="_blank" rel="noopener noreferrer nofollow" className="text-accent underline">
          {label}
        </a>,
      );
    } else out.push(<em key={k}>{t.slice(1, -1)}</em>);
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Headings (#, ##, ###), bullet and numbered lists, paragraphs. */
export function Markdown({ text, className }: { text: string; className?: string }) {
  const blocks: ReactNode[] = [];
  const lines = text.split("\n");
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const Tag = list.ordered ? "ol" : "ul";
    blocks.push(
      <Tag key={`l${blocks.length}`} className={clsx("ml-5", list.ordered ? "list-decimal" : "list-disc")}>
        {list.items.map((it, i) => (
          <li key={i}>{inline(it, `li${blocks.length}-${i}`)}</li>
        ))}
      </Tag>,
    );
    list = null;
  };
  lines.forEach((raw, n) => {
    const line = raw.trimEnd();
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (bullet || numbered) {
      const ordered = !!numbered;
      if (list && list.ordered !== ordered) flush();
      list ??= { ordered, items: [] };
      list.items.push((bullet ?? numbered)![1]);
      return;
    }
    flush();
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    if (h) {
      const size = ["text-base", "text-sm", "text-sm"][h[1].length - 1];
      blocks.push(
        <p key={`h${n}`} className={clsx("font-semibold text-fg", size)}>
          {inline(h[2], `h${n}`)}
        </p>,
      );
    } else if (line.trim()) blocks.push(<p key={`p${n}`}>{inline(line, `p${n}`)}</p>);
  });
  flush();
  return <div className={clsx("flex flex-col gap-1 text-sm text-fg-soft", className)}>{blocks}</div>;
}

/** A textarea with buttons that insert Markdown around the selection. */
export function MarkdownEditor({ value, onChange, rows = 5, placeholder, label }: { value: string; onChange: (v: string) => void; rows?: number; placeholder?: string; label: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const wrap = (before: string, after = "", linePrefix = false) => {
    const el = ref.current;
    if (!el) return;
    const { selectionStart: a, selectionEnd: b } = el;
    const picked = value.slice(a, b) || "text";
    let next: string;
    if (linePrefix) {
      const start = value.lastIndexOf("\n", a - 1) + 1;
      next = value.slice(0, start) + before + value.slice(start);
    } else next = value.slice(0, a) + before + picked + after + value.slice(b);
    onChange(next);
    requestAnimationFrame(() => el.focus());
  };
  const tool = "rounded p-1 text-muted hover:bg-hover hover:text-fg";
  return (
    <div className="flex flex-col rounded border border-line bg-surface">
      <div className="flex gap-0.5 border-b border-line px-1 py-0.5">
        <button type="button" title="Heading" aria-label="Heading" className={tool} onClick={() => wrap("## ", "", true)}><MdTitle size={16} /></button>
        <button type="button" title="Bold" aria-label="Bold" className={tool} onClick={() => wrap("**", "**")}><MdFormatBold size={16} /></button>
        <button type="button" title="Italic" aria-label="Italic" className={tool} onClick={() => wrap("*", "*")}><MdFormatItalic size={16} /></button>
        <button type="button" title="Bullet list" aria-label="Bullet list" className={tool} onClick={() => wrap("- ", "", true)}><MdFormatListBulleted size={16} /></button>
        <button type="button" title="Numbered list" aria-label="Numbered list" className={tool} onClick={() => wrap("1. ", "", true)}><MdFormatListNumbered size={16} /></button>
        <button type="button" title="Link" aria-label="Link" className={tool} onClick={() => wrap("[", "](https://)")}><MdLink size={16} /></button>
      </div>
      <textarea ref={ref} aria-label={label} value={value} rows={rows} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className="resize-y bg-transparent p-2 text-sm text-fg outline-none" />
    </div>
  );
}

export const SESSIONS = [
  { id: "asian", label: "Asian" },
  { id: "london", label: "London" },
  { id: "overlap", label: "London / New York" },
  { id: "new_york", label: "New York" },
  { id: "custom", label: "Custom" },
] as const;

export function sessionLabel(id: string): string {
  return SESSIONS.find((s) => s.id === id)?.label ?? (id || "–");
}
