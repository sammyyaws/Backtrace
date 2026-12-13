import clsx from "clsx";

export default function Divider({ vertical = true }: { vertical?: boolean }) {
  return <div className={clsx("shrink-0 bg-line", vertical ? "mx-1 h-5 w-px" : "my-1 h-px w-6")} />;
}
