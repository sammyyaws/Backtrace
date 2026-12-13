import Chartframe from "./Chartframe";
import Navbar from "./Navbar";
import RightsideBar from "./RightsideBar";

function Home() {
  return (
    <>
      <Navbar />
      <div className="flex flex-row">
        {/** frame container */}
        <Chartframe />
        <RightsideBar />
      </div>
    </>
  );
}

export default Home;
