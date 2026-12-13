import clsx from "clsx";

export default function Divider({ vertical = true, className }: { vertical?: boolean; className?: string }) {
  return <div className={clsx("shrink-0 bg-line", vertical ? "mx-1 h-5 w-px max-md:hidden" : "my-1 h-px w-6", className)} />;
}
