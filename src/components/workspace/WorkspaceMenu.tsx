"use client";

import clsx from "clsx";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { MdAdd, MdCheck, MdDeleteOutline, MdEdit, MdOutlineSave } from "react-icons/md";
import { useAppSelector } from "@/store/hooks";
import { useWorkspaceService } from "@/store/persistence/usePersistence";
import ToolButton from "./ToolButton";

const SAVE_LABEL = { saved: "All changes saved", saving: "Saving…", error: "Couldn't save changes" } as const;

/**
 * Workspace menu (SRS §3.7): switch, create, rename and delete workspaces.
 * Changes are saved automatically, so this also shows the save status.
 */
export default function WorkspaceMenu() {
  const service = useWorkspaceService();
  const { items, activeId, status, saveState } = useAppSelector((s) => s.workspace);
  const [open, setOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const active = items.find((i) => i.id === activeId);
  const unavailable = status === "unavailable";
  const statusText = unavailable ? "Not saved: browser storage is unavailable" : SAVE_LABEL[saveState];

  return (
    <div ref={boxRef} className="relative">
      <ToolButton
        label={`Workspace: ${active?.name ?? "—"} · ${statusText}`}
        onClick={() => setOpen((o) => !o)}
        active={open}
        disabled={status === "loading"}
        className="relative"
      >
        <MdOutlineSave size={18} />
        <span className="max-w-28 truncate text-xs max-md:hidden">{active?.name ?? "Workspace"}</span>
        <span
          aria-hidden
          className={clsx(
            "absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full",
            unavailable || saveState === "error" ? "bg-down" : saveState === "saving" ? "bg-accent" : "bg-up",
          )}
        />
      </ToolButton>

      {open && (
        <div className="absolute right-0 top-9 z-30 w-72 rounded-md border border-line bg-raised shadow-xl max-md:fixed max-md:inset-x-2 max-md:top-12 max-md:w-auto">
          <div className="border-b border-line px-3 py-2 text-xs text-muted">{statusText}</div>
          <ul className="max-h-72 overflow-y-auto py-1">
            {items.map((w) => (
              <li key={w.id} className="flex items-center">
                {renamingId === w.id ? (
                  <RenameForm
                    initial={w.name}
                    onSubmit={(name) => {
                      void service.rename(w.id, name);
                      setRenamingId(null);
                    }}
                    onCancel={() => setRenamingId(null)}
                  />
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        void service.switchTo(w.id);
                        setOpen(false);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-hover max-md:py-2.5"
                    >
                      <MdCheck size={16} className={clsx("shrink-0", w.id === activeId ? "text-accent" : "opacity-0")} />
                      <span className="truncate text-fg">{w.name}</span>
                    </button>
                    <ToolButton label={`Rename ${w.name}`} onClick={() => setRenamingId(w.id)}>
                      <MdEdit size={15} />
                    </ToolButton>
                    <ToolButton
                      label={deletingId === w.id ? `Confirm delete ${w.name}` : `Delete ${w.name}`}
                      disabled={items.length <= 1}
                      className={clsx("mr-1", deletingId === w.id && "text-down")}
                      onClick={() => {
                        if (deletingId !== w.id) return setDeletingId(w.id);
                        setDeletingId(null);
                        void service.remove(w.id);
                      }}
                    >
                      {deletingId === w.id ? <span className="text-xs">Delete?</span> : <MdDeleteOutline size={16} />}
                    </ToolButton>
                  </>
                )}
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => {
              void service.create();
              setOpen(false);
            }}
            className="flex w-full items-center gap-2 border-t border-line px-3 py-2 text-sm text-accent hover:bg-hover max-md:py-3"
          >
            <MdAdd size={16} /> New workspace
          </button>
        </div>
      )}
    </div>
  );
}

function RenameForm({ initial, onSubmit, onCancel }: { initial: string; onSubmit: (name: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState(initial);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (value.trim()) onSubmit(value);
  };
  return (
    <form onSubmit={submit} className="flex flex-1 items-center gap-1 px-2 py-1">
      <input
        autoFocus
        value={value}
        maxLength={40}
        aria-label="Workspace name"
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
        className="h-8 min-w-0 flex-1 rounded border border-line bg-transparent px-2 text-sm text-fg outline-none focus:border-accent max-md:text-base"
      />
      <button type="submit" disabled={!value.trim()} className="h-8 rounded px-2 text-xs text-accent hover:bg-hover disabled:opacity-35">
        Save
      </button>
    </form>
  );
}
