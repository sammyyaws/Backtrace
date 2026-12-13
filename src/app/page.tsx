import Link from "next/link";

/** Landing page (SRS §9.2). */
export default function LandingPage() {
  return (
    <main className="dark flex min-h-dvh bg-canvas flex-col items-center justify-center gap-6 px-6 text-center">
      <h1 className="text-4xl font-bold tracking-tight text-accent">BACKTRACE</h1>
      <p className="max-w-xl text-muted">
        Free charting and technical analysis with unlimited drawings. Your market. Your analysis. Your freedom.
      </p>
      <Link
        href="/chart"
        className="rounded-md bg-accent px-5 py-2.5 text-sm font-semibold text-canvas hover:opacity-90"
      >
        Open chart
      </Link>
    </main>
  );
}
