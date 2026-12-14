"use client";

import { useField } from "formik";
import type { ReactNode } from "react";

/** A checkbox wired to Formik (boolean value). The label can hold links, e.g. to the terms. */
export default function CheckboxField({ name, label, id }: { name: string; label: ReactNode; id?: string }) {
  const [{ value: _value, ...field }, meta] = useField<boolean>({ name, type: "checkbox" }); // eslint-disable-line @typescript-eslint/no-unused-vars
  const fieldId = id ?? `field-${name}`;
  const error = meta.touched ? meta.error : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-start gap-3">
        <input
          id={fieldId}
          type="checkbox"
          {...field}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${fieldId}-error` : undefined}
          className="mt-0.5 h-[18px] w-[18px] shrink-0 cursor-pointer accent-sky-400"
        />
        <label htmlFor={fieldId} className="text-sm leading-snug text-slate-300">{label}</label>
      </div>
      {error && <p id={`${fieldId}-error`} className="pl-[30px] text-sm text-[#ff8a87]">{error}</p>}
    </div>
  );
}
