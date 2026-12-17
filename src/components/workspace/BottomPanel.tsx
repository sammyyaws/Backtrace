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
    <section
      className={clsx(
        "shrink-0 border-t border-line bg-panel",
        // Phones: no always-on strip eating chart height; open it as a sheet over the chart.
        "max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-30 max-md:pb-[env(safe-area-inset-bottom)] max-md:shadow-2xl",
        !open && "max-md:hidden",
      )}
    >
      <div className="flex h-9 items-center gap-1 px-2">
        {BOTTOM_PANEL_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            title={t.component ? t.label : `${t.label} (${t.phase})`}
            onClick={() => {
              setActiveId(t.id);
              if (!open) dispatch(toggleBottomPanel());
            }}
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
        <div className={clsx("overflow-auto", active?.tall ? "h-72 max-md:h-[52dvh]" : "h-40 max-md:h-[40dvh]")}>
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
