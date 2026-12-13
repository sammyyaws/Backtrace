import Link from "next/link";

/** Landing page (SRS §9.2). */
export default function LandingPage() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 px-6 text-center">
      <h1 className="text-4xl font-bold tracking-tight text-sky-400">BACKTRACE</h1>
      <p className="max-w-xl text-slate-400">
        Free charting and technical analysis with unlimited drawings. Your market. Your analysis. Your freedom.
      </p>
      <Link
        href="/chart"
        className="rounded-md bg-sky-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-400"
      >
        Open chart
      </Link>
    </main>
  );
}
