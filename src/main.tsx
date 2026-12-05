import {createRoot} from "react-dom/client";
import {ensureAuth} from "./supa";
import {Admin,Play,Board} from "./App";
ensureAuth().then(uid=>{
  const v=location.pathname.startsWith("/play")?<Play uid={uid}/>:location.pathname.startsWith("/board")?<Board/>:<Admin/>;
  createRoot(document.getElementById("root")!).render(v);});
