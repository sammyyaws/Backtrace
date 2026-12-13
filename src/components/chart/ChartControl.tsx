import clsx from "clsx";
import type { ReactNode } from "react";

interface Props {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
}

/** Small overlay button used on top of the chart canvas. */
export default function ChartControl({ label, active, onClick, children }: Props) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={clsx(
        "flex items-center justify-center rounded px-2 py-1 text-xs font-medium hover:bg-hover hover:text-fg max-md:min-h-9 max-md:min-w-9",
        active ? "text-accent" : "text-muted",
      )}
    >
      {children}
    </button>
  );
}
