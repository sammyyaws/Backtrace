import clsx from "clsx";
import type { ReactNode } from "react";

/**
 * The accessible frame every form field shares: label, optional hint, the control, and the error.
 * Fields pass `describedBy` ids to their control so screen readers read the hint and error with it.
 *
 *   <FieldShell id="email" label="Email" error={...}>{(a11y) => <input id="email" {...a11y} />}</FieldShell>
 */
export interface FieldA11y {
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
}

export default function FieldShell({ id, label, hint, error, labelAside, className, children }: {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: string;
  /** Right side of the label row, e.g. a "Forgot password?" link. */
  labelAside?: ReactNode;
  className?: string;
  children: (a11y: FieldA11y) => ReactNode;
}) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  return (
    <div className={clsx("flex flex-col gap-1.5", className)}>
      <div className="flex items-baseline justify-between gap-4">
        <label htmlFor={id} className="text-sm font-medium">{label}</label>
        {labelAside}
      </div>
      {children({ "aria-describedby": describedBy, "aria-invalid": error ? true : undefined })}
      {hint && <div id={hintId} className="text-sm text-muted">{hint}</div>}
      {error && (
        <p id={errorId} className="text-sm text-[#ff8a87]">
          {error}
        </p>
      )}
    </div>
  );
}

/** Shared input styling, so every text-like control looks the same. */
export const inputClass = (invalid: boolean) =>
  clsx(
    "h-11 w-full rounded-md border bg-[#0b0e14] px-3 text-[15px] text-fg placeholder:text-slate-500 transition-colors",
    "focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70",
    invalid ? "border-[#ef5350]" : "border-white/15 hover:border-white/30 focus:border-sky-400",
  );
