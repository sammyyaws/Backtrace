import clsx from "clsx";
import type { ReactNode } from "react";
import { MdCheckCircle, MdErrorOutline } from "react-icons/md";

/**
 * A message about the whole form (not one field): a failed login, a server that can't be reached,
 * or a success note. role="alert" makes screen readers announce it when it appears.
 */
export default function FormAlert({ tone = "error", children }: { tone?: "error" | "success"; children: ReactNode }) {
  const Icon = tone === "error" ? MdErrorOutline : MdCheckCircle;
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={clsx(
        "flex gap-3 rounded-md border px-3 py-2.5 text-sm leading-snug",
        tone === "error" ? "border-danger/40 bg-danger/10 text-danger" : "border-success/40 bg-success/10 text-success",
      )}
    >
      <Icon size={18} aria-hidden className="mt-px shrink-0" />
      <div>{children}</div>
    </div>
  );
}
