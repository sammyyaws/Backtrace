import React from 'react'
import Chartframe from '../components/Chartframe'
import Navbar from '../components/Navbar'
import RightsideBar from '../components/RightsideBar'






function Home() {
  return (
    <>
    <Navbar/>

<div className='flex flex-row'>
    {/**frame container */}
  <Chartframe/>
   <RightsideBar/> 
   </div>
    </>
  )
}

export default Home