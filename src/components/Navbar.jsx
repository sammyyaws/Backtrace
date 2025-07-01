import React from 'react'
import { NavBarClass } from '../styles/NavbarClass'
import { Navbarsessions } from '../styles/NavbarSessions'
import ChartTypeIcon from './ChartypeIcon'
import { ChartTypeIconsClass } from '../styles/ChartTypeIconsClass'
import clsx from 'clsx'
function Navbar() {
  return (
    <div>
    <nav className={NavBarClass} dir="ltr"> 
       {/**chart type picker*/}
     <div className={clsx(Navbarsessions,ChartTypeIconsClass)}>
 <ChartTypeIcon iconType='candlestickchart'/>
<ChartTypeIcon iconType='linechart'/>
<ChartTypeIcon iconType='areachart'/>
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