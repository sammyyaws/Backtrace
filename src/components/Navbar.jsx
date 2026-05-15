import React from 'react'
import { NavBarClass } from '../styles/NavbarClass'
import { Navbarsessions } from '../styles/NavbarSessions'
import NavbarIcon from './NavbarIcons'
import { ChartTypeIconsClass } from '../styles/ChartTypeIconsClass'
import clsx from 'clsx'
function Navbar() {
  return (
    <div>
    <nav className={NavBarClass} dir="ltr"> 
       {/**chart type picker*/}
     <div className={clsx(Navbarsessions,ChartTypeIconsClass)}>
 <NavbarIcon iconType='candlestickchart'/>
<NavbarIcon iconType='linechart'/>
<NavbarIcon iconType='areachart'/>
     </div>
    {/**timeframe picker */}
     <div className={Navbarsessions}>Timeframes</div>
     {/**drawing tools picker */}
     <div className={Navbarsessions}>Drawing tools</div>
       {/**replay */}
     <div className={Navbarsessions}>replay</div>
      {/**symbol and profile button session */}
     <div className={Navbarsessions}>My Account</div>
    </nav>


    </div>
  )
}

export default Navbar