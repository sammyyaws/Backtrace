"use client";

import clsx from "clsx";
import { useDispatch, useSelector } from "react-redux";
import { NavBarClass } from "../styles/NavbarClass";
import { Navbarsessions } from "../styles/NavbarSessions";
import { ChartTypeIconsClass } from "../styles/ChartTypeIconsClass";
import NavbarIcon from "./NavbarIcons";
import { selectChartType, setChartType } from "@/store/slices/chartSlice";

const CHART_TYPES = ["candlestick", "line", "area"];

function Navbar() {
  const dispatch = useDispatch();
  const chartType = useSelector(selectChartType);

  return (
    <div>
      <nav className={NavBarClass} dir="ltr">
        {/** chart type picker */}
        <div className={clsx(Navbarsessions, ChartTypeIconsClass)}>
          {CHART_TYPES.map((type) => (
            <NavbarIcon
              key={type}
              iconType={type}
              active={chartType === type}
              onClick={() => dispatch(setChartType(type))}
            />
          ))}
        </div>
        {/** timeframe picker */}
        <div className={Navbarsessions}>Timeframes</div>
        {/** drawing tools picker */}
        <div className={Navbarsessions}>Drawing tools</div>
        {/** replay */}
        <div className={Navbarsessions}>replay</div>
        {/** symbol and profile button section */}
        <div className={Navbarsessions}>My Account</div>
      </nav>
    </div>
  );
}

export default Navbar;
