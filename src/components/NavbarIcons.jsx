import React from 'react'
import { MdCandlestickChart } from "react-icons/md";
import { AiOutlineLineChart } from "react-icons/ai";
import { MdOutlineAreaChart } from "react-icons/md";
function NavbarIcon({iconType}) {
switch(iconType){
    case 'linechart':
        return (<div className='mx-1 p-1 border-1 border-slate-600 rounded-md shadow-md'><AiOutlineLineChart/></div>);
    case 'candlestickchart':
        return(<div className='mx-1 p-1 border-1 border-slate-600 rounded-md shadow-md'><MdCandlestickChart/></div>);
    
     case "areachart":
        return(<div className='mx-1 p-1 border-1 border-slate-600 rounded-md shadow-md'><MdOutlineAreaChart/></div>);
        case "renkochart":
        return(<></>);
    case "heikinashichart":
        return(<></>);
    case "min1":
        return(<></>);
}
}

export default NavbarIcon