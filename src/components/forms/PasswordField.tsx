"use client";

import clsx from "clsx";
import { useField } from "formik";
import { useState, type ReactNode } from "react";
import { MdCheck, MdVisibility, MdVisibilityOff } from "react-icons/md";
import FieldShell, { inputClass } from "./FieldShell";

/**
 * Password input wired to Formik, with a show/hide button and an optional live checklist of
 * requirements (each rule ticks as it is met). The checklist doubles as the field's hint text.
 */
export interface PasswordRule {
  label: string;
  test: (value: string) => boolean;
}

export default function PasswordField({ name, label, rules, autoComplete = "current-password", labelAside, id }: {
  name: string;
  label: ReactNode;
  rules?: PasswordRule[];
  autoComplete?: "current-password" | "new-password";
  labelAside?: ReactNode;
  id?: string;
}) {
  const [field, meta] = useField<string>(name);
  const [visible, setVisible] = useState(false);
  const fieldId = id ?? `field-${name}`;
  const error = meta.touched ? meta.error : undefined;
  const value = field.value ?? "";

  const hint = rules && (
    <ul className="grid gap-1 sm:grid-cols-2">
      {rules.map((r) => {
        const ok = r.test(value);
        return (
          <li key={r.label} className={clsx("flex items-center gap-1.5", ok ? "text-[#4fd1c5]" : "text-muted")}>
            {ok ? <MdCheck aria-hidden /> : <span aria-hidden className="inline-block h-1 w-1 rounded-full bg-current mx-[5px]" />}
            {r.label}
            <span className="sr-only">{ok ? "(met)" : "(not met)"}</span>
          </li>
        );
      })}
    </ul>
  );

  return (
    <FieldShell id={fieldId} label={label} hint={hint} error={error} labelAside={labelAside}>
      {(a11y) => (
        <div className="relative">
          <input id={fieldId} type={visible ? "text" : "password"} autoComplete={autoComplete} {...field} {...a11y} className={clsx(inputClass(!!error), "pr-11")} />
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? "Hide password" : "Show password"}
            aria-pressed={visible}
            className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-md text-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-sky-400"
          >
            {visible ? <MdVisibilityOff size={20} /> : <MdVisibility size={20} />}
          </button>
        </div>
      )}
    </FieldShell>
  );
}
