"use client";

import clsx from "clsx";
import { MdCandlestickChart, MdOutlineAreaChart } from "react-icons/md";
import { AiOutlineLineChart } from "react-icons/ai";

const ICONS = {
  candlestick: { Icon: MdCandlestickChart, label: "Candlestick chart" },
  line: { Icon: AiOutlineLineChart, label: "Line chart" },
  area: { Icon: MdOutlineAreaChart, label: "Area chart" },
};

function NavbarIcon({ iconType, active = false, onClick }) {
  const entry = ICONS[iconType];
  if (!entry) return null;
  const { Icon, label } = entry;

  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={clsx(
        "mx-1 p-1 border border-slate-600 rounded-md shadow-md",
        active && "bg-slate-700 text-white"
      )}
    >
      <Icon />
    </button>
  );
}

export default NavbarIcon;
