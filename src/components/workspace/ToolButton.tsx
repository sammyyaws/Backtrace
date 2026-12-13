import clsx from "clsx";
import type { ButtonHTMLAttributes, ReactNode } from "react";

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  active?: boolean;
  label: string;
  children: ReactNode;
}

/** Compact icon/text button used across toolbars, with a tooltip (SRS §5.5). */
export default function ToolButton({ active, label, children, className, ...rest }: Props) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      className={clsx(
        "flex h-8 min-w-8 items-center justify-center gap-1 rounded px-1.5 text-sm transition-colors",
        "text-slate-600 hover:bg-slate-200 hover:text-slate-900",
        "dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white",
        "disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent",
        active && "bg-slate-200 text-sky-600 dark:bg-slate-800 dark:text-sky-400",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
