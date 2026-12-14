"use client";

import { useField } from "formik";
import type { InputHTMLAttributes, ReactNode } from "react";
import FieldShell, { inputClass } from "./FieldShell";

/**
 * A text-like input wired to Formik by `name` (text, email, number, url, ...). The error shows once
 * the field has been touched (left or submitted), so people are not told off while still typing.
 */
export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "name" | "id"> {
  name: string;
  label: ReactNode;
  hint?: ReactNode;
  labelAside?: ReactNode;
  id?: string;
}

export default function TextField({ name, label, hint, labelAside, id, className, ...input }: TextFieldProps) {
  const [field, meta] = useField(name);
  const fieldId = id ?? `field-${name}`;
  const error = meta.touched ? meta.error : undefined;
  return (
    <FieldShell id={fieldId} label={label} hint={hint} error={error} labelAside={labelAside} className={className}>
      {(a11y) => <input id={fieldId} {...field} {...input} {...a11y} className={inputClass(!!error)} />}
    </FieldShell>
  );
}
