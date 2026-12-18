"use client";

import clsx from "clsx";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { MdCloudDone, MdCloudOff, MdCloudQueue, MdCloudSync, MdLogout, MdMenuBook, MdOutlineAccountCircle, MdSync } from "react-icons/md";
import { useAppSelector } from "@/store/hooks";
import type { AccountState } from "@/store/slices/accountSlice";
import { useCloudSync } from "@/store/persistence/usePersistence";
import ToolButton from "./ToolButton";

const SYNC_LABEL: Record<AccountState["sync"], string> = {
  synced: "Synced to your account",
  syncing: "Syncing…",
  pending: "Changes waiting to sync",
  offline: "Offline: changes are saved on this device and will sync when you're back online",
  error: "Couldn't sync",
};

const SYNC_ICON = { synced: MdCloudDone, syncing: MdCloudSync, pending: MdCloudQueue, offline: MdCloudOff, error: MdCloudOff } as const;

/**
 * Account button in the top toolbar: "Sign in" for guests; for a logged-in user, a menu with the
 * cloud sync status, "Sync now" and "Log out".
 */
export default function AccountMenu() {
  const cloud = useCloudSync();
  const { status, user, sync, syncError, lastSyncedAt } = useAppSelector((s) => s.account);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !boxRef.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (status === "checking") return null;

  if (status === "guest" || !user) {
    return (
      <Link
        href="/login"
        title="Sign in to save your workspaces to your account and use them on any device"
        className="ml-1 flex h-8 shrink-0 items-center gap-1 rounded px-2 text-xs font-medium text-accent hover:bg-hover max-md:h-9"
      >
        <MdOutlineAccountCircle size={18} />
        <span className="max-md:hidden">Sign in</span>
      </Link>
    );
  }

  const SyncIcon = SYNC_ICON[sync];
  const label = sync === "error" && syncError ? `${SYNC_LABEL.error}: ${syncError}` : SYNC_LABEL[sync];

  const logout = async () => {
    setBusy(true);
    await cloud.logout();
    window.location.reload(); // start clean as a guest
  };

  return (
    <div ref={boxRef} className="relative">
      <ToolButton label={`${user.name} · ${SYNC_LABEL[sync]}`} active={open} onClick={() => setOpen((o) => !o)} className="relative">
        <span aria-hidden className="flex h-6 w-6 items-center justify-center rounded-full bg-accent text-xs font-semibold text-on-accent">
          {initial(user.name || user.email)}
        </span>
        <span
          aria-hidden
          className={clsx(
            "absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full",
            sync === "synced" ? "bg-up" : sync === "offline" || sync === "error" ? "bg-down" : "bg-accent",
          )}
        />
      </ToolButton>

      {open && (
        <div className="absolute right-0 top-9 z-30 w-72 rounded-md border border-line bg-raised shadow-xl max-md:fixed max-md:inset-x-2 max-md:top-12 max-md:w-auto">
          <div className="border-b border-line px-3 py-2.5">
            <div className="truncate text-sm font-medium text-fg">{user.name}</div>
            <div className="truncate text-xs text-muted">{user.email}</div>
          </div>
          <div className="flex items-start gap-2 border-b border-line px-3 py-2.5 text-xs text-muted">
            <SyncIcon size={16} className={clsx("mt-px shrink-0", sync === "synced" ? "text-up" : sync === "offline" || sync === "error" ? "text-down" : "text-accent")} />
            <span>
              {label}
              {sync === "synced" && lastSyncedAt && <span className="block text-subtle">Last synced {timeAgo(lastSyncedAt)}</span>}
            </span>
          </div>
          <Link href="/journal" className="flex w-full items-center gap-2 px-3 py-2 text-sm text-fg hover:bg-hover max-md:py-3">
            <MdMenuBook size={16} /> Trading journal
          </Link>
          <button
            type="button"
            disabled={busy || sync === "syncing"}
            onClick={() => void cloud.syncNow()}
            className="flex w-full items-center gap-2 px-3 py-2 text-sm text-fg hover:bg-hover disabled:opacity-35 max-md:py-3"
          >
            <MdSync size={16} /> Sync now
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void logout()}
            className="flex w-full items-center gap-2 border-t border-line px-3 py-2 text-sm text-down hover:bg-hover disabled:opacity-35 max-md:py-3"
          >
            <MdLogout size={16} /> {busy ? "Logging out…" : "Log out"}
          </button>
        </div>
      )}
    </div>
  );
}

const initial = (s: string) => (s.trim()[0] ?? "?").toUpperCase();

function timeAgo(ms: number) {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
}
