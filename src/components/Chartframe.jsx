import React from 'react'
import { useEffect,useRef } from 'react'
import { CandlestickSeries, createChart } from 'lightweight-charts'
import { ChartFrameClass } from '../styles/ChartFrameClass';
function Chartframe() {
//reference the dom for the display of the chart
const ChartContainerId=useRef();
const bgStyles={ layout:{
    background:{type:'solid',color:"white"},
}}



useEffect(()=>{
    //chechking if the refernces Dom node is null after page loads
    if (!ChartContainerId.current) return;

    //using the createChart function which takes some parameters, first is the dom location to display the chart and the second is an object which is use to specify the dimension of the chart panel 
   const  chart=createChart(ChartContainerId.current,{
    width:ChartContainerId.current.clientWidth,
    height:ChartContainerId.current.clientHeight,
    bgStyles
   }
   )
   //handling the chart resize
   const handleResize=()=>{
    chart.resize(ChartContainerId.current.clientWidth,ChartContainerId.current.clientHeight)
   };
   //adding eventlistener
   window.addEventListener("resize",handleResize);

const candles=chart.addSeries(CandlestickSeries,{
    upColor:"#4284f5",downColor:"#f54242", wickDownColor:'#08080d',wickUpColor:"#08080d",borderVisible:"false"
})

candles.setData([
      { time: '2018-12-22', open: 75.16, high: 82.84, low: 36.16, close: 45.72 },
    { time: '2018-12-23', open: 45.12, high: 53.90, low: 45.12, close: 48.09 },
    { time: '2018-12-24', open: 60.71, high: 60.71, low: 53.39, close: 59.29 },
    { time: '2018-12-25', open: 68.26, high: 68.26, low: 59.04, close: 60.50 },
    { time: '2018-12-26', open: 67.71, high: 105.85, low: 66.67, close: 91.04 },
    { time: '2018-12-27', open: 91.04, high: 121.40, low: 82.70, close: 111.40 },
    { time: '2018-12-28', open: 111.51, high: 142.83, low: 103.34, close: 131.25 },
    { time: '2018-12-29', open: 131.33, high: 151.17, low: 77.68, close: 96.43 },
    { time: '2018-12-30', open: 106.33, high: 110.20, low: 90.39, close: 98.10 },
    { time: '2018-12-31', open: 109.87, high: 114.69, low: 85.66, close: 111.26 },
]

)
chart.timeScale().fitContent()

   //cleanup functions
//clean chart
   const cleanChart=()=>{
   chart.remove();
   }
//clean resizeEvent
 const CleanChartResize=()=>{
  window.removeEventListener("resize",handleResize)
 }
  return ()=>{
  cleanChart();
  CleanChartResize();
  };


},[]
)




  return (
    <div className={ChartFrameClass} ref={ChartContainerId} ></div>
  )
}

export default Chartframe