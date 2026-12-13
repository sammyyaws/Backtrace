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
        "flex h-8 min-w-8 max-md:h-9 max-md:min-w-9 items-center justify-center gap-1 rounded px-1.5 text-sm text-muted transition-colors",
        "hover:bg-hover hover:text-fg",
        "disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent",
        active && "bg-hover text-accent",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
