"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { MdArrowBack } from "react-icons/md";
import { importBacktesting, type TradeFilters } from "@/lib/api/journal";
import { useCloudSync, useWorkspaceService } from "@/store/persistence/usePersistence";
import { useAppSelector } from "@/store/hooks";
import { loadCatalog } from "@/lib/market/catalog";
import AccountMenu from "@/components/workspace/AccountMenu";
import Dashboard from "./Dashboard";
import DailyView from "./DailyView";
import FilterBar from "./FilterBar";
import NotesView from "./NotesView";
import PsychologyView from "./PsychologyView";
import ReportsView from "./ReportsView";
import SessionsView from "./SessionsView";
import StrategiesView from "./StrategiesView";
import TradesView from "./TradesView";
import { Tabs } from "./ui";

type Tab = "dashboard" | "trades" | "daily" | "strategies" | "sessions" | "psychology" | "notes" | "reports";
const TABS: { id: Tab; label: string }[] = [
  { id: "dashboard", label: "Dashboard" },
  { id: "trades", label: "Trades" },
  { id: "daily", label: "Daily journal" },
  { id: "strategies", label: "Strategies" },
  { id: "sessions", label: "Sessions" },
  { id: "psychology", label: "Psychology" },
  { id: "notes", label: "Notes" },
  { id: "reports", label: "Reports & imports" },
];
const FILTERED: Tab[] = ["dashboard", "trades", "psychology", "reports"];

/** The trading journal (journal spec): account required, every record private to its owner. */
export default function JournalApp() {
  const theme = useAppSelector((s) => s.ui.theme);
  const status = useAppSelector((s) => s.account.status);
  const service = useWorkspaceService();
  const cloud = useCloudSync();
  const [tab, setTab] = useState<Tab>("dashboard");
  const [filters, setFilters] = useState<TradeFilters>({});

  // Backtest trades made before the journal existed: brought in once per browser (repeats change nothing).
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (status !== "signedIn") return;
    let done = false;
    try {
      done = localStorage.getItem("journal:backtests-imported") === "1";
    } catch {
      /* storage blocked: import again, it's harmless */
    }
    const finish = () => setReady(true);
    if (done) {
      finish();
      return;
    }
    importBacktesting()
      .then(() => {
        try {
          localStorage.setItem("journal:backtests-imported", "1");
        } catch {
          /* ignore */
        }
      })
      .catch(() => undefined)
      .finally(finish);
  }, [status]);

  // Same start-up as the chart: saved preferences (theme), then the account.
  useEffect(() => {
    void service.init().then(() => cloud.start());
    void loadCatalog();
  }, [service, cloud]);

  return (
    <div className={`${theme} flex min-h-dvh flex-col bg-canvas text-fg`}>
      <header className="sticky top-0 z-20 flex h-12 items-center gap-2 border-b border-line bg-panel px-3">
        <Link href="/chart" className="flex items-center gap-1 rounded px-2 py-1 text-sm text-muted hover:bg-hover hover:text-fg">
          <MdArrowBack size={18} /> <span className="max-sm:hidden">Chart</span>
        </Link>
        <h1 className="text-sm font-semibold">Trading journal</h1>
        <div className="ml-auto">
          <AccountMenu />
        </div>
      </header>
      {status === "checking" ? (
        <p className="p-6 text-sm text-muted">Checking your account…</p>
      ) : status !== "signedIn" ? (
        <div className="mx-auto flex max-w-md flex-col items-center gap-3 p-10 text-center">
          <p className="text-sm">Your journal is kept in your account, so you can open it on any device.</p>
          <div className="flex gap-2">
            <Link href="/login" className="rounded bg-accent px-3 py-1.5 text-sm font-medium text-on-accent">Sign in</Link>
            <Link href="/register" className="rounded border border-line px-3 py-1.5 text-sm">Create account</Link>
          </div>
        </div>
      ) : !ready ? (
        <p className="p-6 text-sm text-muted">Loading your journal…</p>
      ) : (
        <main className="mx-auto flex w-full max-w-7xl flex-col gap-3 p-3">
          <Tabs tabs={TABS} active={tab} onChange={setTab} />
          {FILTERED.includes(tab) && <FilterBar value={filters} onChange={setFilters} />}
          {tab === "dashboard" && <Dashboard filters={filters} />}
          {tab === "trades" && <TradesView filters={filters} />}
          {tab === "daily" && <DailyView />}
          {tab === "strategies" && <StrategiesView />}
          {tab === "sessions" && <SessionsView />}
          {tab === "psychology" && <PsychologyView filters={filters} />}
          {tab === "notes" && <NotesView />}
          {tab === "reports" && <ReportsView filters={filters} />}
        </main>
      )}
    </div>
  );
}
