"use client";

import clsx from "clsx";
import { useState } from "react";
import { MdExpandLess, MdExpandMore } from "react-icons/md";
import { BOTTOM_PANEL_TABS } from "@/config/bottomPanel";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { toggleBottomPanel } from "@/store/slices/uiSlice";
import ToolButton from "./ToolButton";

/** Bottom panel (SRS §3.1.5). Tabs come from src/config/bottomPanel.ts. */
export default function BottomPanel() {
  const dispatch = useAppDispatch();
  const open = useAppSelector((s) => s.ui.bottomPanelOpen);
  const [activeId, setActiveId] = useState(BOTTOM_PANEL_TABS[0]?.id);
  const active = BOTTOM_PANEL_TABS.find((t) => t.id === activeId);
  const Content = active?.component;

  return (
    <section className="shrink-0 border-t border-line bg-panel">
      <div className="flex h-9 items-center gap-1 px-2">
        {BOTTOM_PANEL_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            title={t.component ? t.label : `${t.label} (${t.phase})`}
            onClick={() => setActiveId(t.id)}
            className={clsx(
              "rounded px-2 py-1 text-xs hover:bg-hover",
              t.id === activeId && open ? "text-accent" : "text-muted",
            )}
          >
            {t.label}
          </button>
        ))}
        <ToolButton
          className="ml-auto"
          label={open ? "Collapse panel" : "Expand panel"}
          onClick={() => dispatch(toggleBottomPanel())}
        >
          {open ? <MdExpandMore size={18} /> : <MdExpandLess size={18} />}
        </ToolButton>
      </div>
      {open && (
        <div className="h-40 overflow-auto">
          {Content ? (
            <Content />
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-muted">
              {active?.label} arrives in {active?.phase}.
            </div>
          )}
        </div>
      )}
    </section>
  );
}
