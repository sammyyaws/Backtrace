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
        tone === "error" ? "border-[#ef5350]/40 bg-[#ef5350]/10 text-[#ffb4b2]" : "border-[#26a69a]/40 bg-[#26a69a]/10 text-[#8be0d6]",
      )}
    >
      <Icon size={18} aria-hidden className="mt-px shrink-0" />
      <div>{children}</div>
    </div>
  );
}
