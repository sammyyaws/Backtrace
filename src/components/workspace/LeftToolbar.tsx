"use client";

import clsx from "clsx";
import { PiArrowUUpLeft, PiArrowUUpRight, PiEye, PiEyeSlash, PiMagnet, PiStack, PiStar, PiStarFill, PiTrash } from "react-icons/pi";
import { CATEGORY_ICONS, POINTER_MODES } from "@/config/drawingTools";
import { CATEGORIES } from "@/lib/drawing/registry";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { setFavoritesBar, setKeepDrawing, setMagnet } from "@/store/slices/drawingPrefsSlice";
import { clearInstrument, redo, setHideAll, undo } from "@/store/slices/drawingsSlice";
import { setPointerMode } from "@/store/slices/toolsSlice";
import { setToolMenu } from "@/store/slices/uiSlice";
import Divider from "./Divider";
import ToolButton from "./ToolButton";

/**
 * Left drawing toolbar (SRS §3.1.2, Drawing Tools Spec §6.1): pointer modes, one button per tool
 * category (opens the picker on that category), then drawing aids and history.
 * `className` lets the mobile dock reuse it as an overlay rail.
 */
export default function LeftToolbar({ className }: { className?: string }) {
  const dispatch = useAppDispatch();
  const pointerMode = useAppSelector((s) => s.tools.pointerMode);
  const activeToolId = useAppSelector((s) => s.tools.activeToolId);
  const toolMenu = useAppSelector((s) => s.ui.toolMenu);
  const { magnet, keepDrawing, favoritesBar, favorites } = useAppSelector((s) => s.drawingPrefs);
  const hideAll = useAppSelector((s) => s.drawings.hideAll);
  const canUndo = useAppSelector((s) => s.drawings.past.length > 0);
  const canRedo = useAppSelector((s) => s.drawings.future.length > 0);
  const instrumentId = useAppSelector((s) => s.chart.instrumentId);
  const count = useAppSelector((s) => s.drawings.order.filter((id) => s.drawings.byId[id].instrumentId === instrumentId).length);

  return (
    <aside className={clsx("flex w-11 shrink-0 flex-col items-center gap-1 border-r border-line bg-panel py-2", className)}>
      {POINTER_MODES.map(({ id, label, icon: Icon }) => (
        <ToolButton key={id} label={label} active={!activeToolId && pointerMode === id} onClick={() => dispatch(setPointerMode(id))}>
          <Icon size={17} />
        </ToolButton>
      ))}
      <Divider vertical={false} />
      {CATEGORIES.map(({ id, name }) => {
        const Icon = CATEGORY_ICONS[id];
        return (
          <ToolButton key={id} label={name} active={toolMenu === id} onClick={() => dispatch(setToolMenu(toolMenu === id ? null : id))}>
            <Icon size={18} />
          </ToolButton>
        );
      })}
      <Divider vertical={false} />
      <ToolButton
        label={favorites.length === 0 ? "Favourites bar (star tools in the picker first)" : favoritesBar.visible ? "Hide favourites bar" : "Show favourites bar"}
        active={favoritesBar.visible && favorites.length > 0}
        // With no favourites yet, open the picker's Favourites tab so the user sees how to add some.
        onClick={() => (favorites.length === 0 ? dispatch(setToolMenu("favorites")) : dispatch(setFavoritesBar({ visible: !favoritesBar.visible })))}
      >
        {favoritesBar.visible && favorites.length > 0 ? <PiStarFill size={17} /> : <PiStar size={17} />}
      </ToolButton>
      <ToolButton label={`Magnet: snap to candle prices (${magnet ? "on" : "off"})`} active={magnet} onClick={() => dispatch(setMagnet(!magnet))}>
        <PiMagnet size={17} />
      </ToolButton>
      <ToolButton label={`Keep drawing: stay in the tool after each drawing (${keepDrawing ? "on" : "off"})`} active={keepDrawing} onClick={() => dispatch(setKeepDrawing(!keepDrawing))}>
        <PiStack size={17} />
      </ToolButton>
      <ToolButton label={hideAll ? "Show all drawings" : "Hide all drawings"} active={hideAll} onClick={() => dispatch(setHideAll(!hideAll))}>
        {hideAll ? <PiEyeSlash size={17} /> : <PiEye size={17} />}
      </ToolButton>
      <Divider vertical={false} />
      <ToolButton label="Undo (Ctrl+Z)" disabled={!canUndo} onClick={() => dispatch(undo())}>
        <PiArrowUUpLeft size={17} />
      </ToolButton>
      <ToolButton label="Redo (Ctrl+Shift+Z)" disabled={!canRedo} onClick={() => dispatch(redo())}>
        <PiArrowUUpRight size={17} />
      </ToolButton>
      <ToolButton
        label="Remove all drawings on this chart"
        disabled={count === 0}
        onClick={() => {
          if (window.confirm(`Remove all ${count} drawings on this chart? You can undo this.`)) dispatch(clearInstrument(instrumentId));
        }}
      >
        <PiTrash size={17} />
      </ToolButton>
    </aside>
  );
}
