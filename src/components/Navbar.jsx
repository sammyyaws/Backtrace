import React from 'react'
import { NavBarClass } from '../styles/NavbarClass'
import { Navbarsessions } from '../styles/NavbarSessions'
function Navbar() {
  return (
    <div>
    <nav className={NavBarClass} dir="ltr"> 
       {/**chart type picker*/}
     <div className={Navbarsessions}>Chart Type</div>
    {/**timeframe picker */}
     <div className={Navbarsessions}>Timeframes</div>
       {/**replay */}
     <div className={Navbarsessions}>replay</div>
      {/**symbol and profile button session */}
     <div className={Navbarsessions}>My Account</div>
    </nav>


    </div>
  )
}

export default Navbar