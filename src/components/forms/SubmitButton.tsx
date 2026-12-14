"use client";

import { useFormikContext } from "formik";
import type { ReactNode } from "react";

/**
 * The form's submit button. Reads Formik's submitting state: disabled while the request runs and
 * shows `pendingLabel`, so a double click cannot send the form twice.
 */
export default function SubmitButton({ children, pendingLabel }: { children: ReactNode; pendingLabel: ReactNode }) {
  const { isSubmitting } = useFormikContext();
  return (
    <button
      type="submit"
      disabled={isSubmitting}
      aria-busy={isSubmitting}
      className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-accent px-4 text-[15px] font-semibold text-on-accent transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-wait disabled:opacity-70"
    >
      {isSubmitting && <span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent motion-reduce:animate-none" />}
      {isSubmitting ? pendingLabel : children}
    </button>
  );
}
