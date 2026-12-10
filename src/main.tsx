import "./theme.css";
import { createRoot } from "react-dom/client";
import { ensureAuth } from "./supa";
import { Admin, Play, Board } from "./App";

ensureAuth().then(uid => {
  const base = import.meta.env.BASE_URL;
  const path = location.pathname.startsWith(base)
    ? "/" + location.pathname.slice(base.length)
    : location.pathname;

  const v = path.startsWith("/play")
    ? <Play uid={uid} />
    : path.startsWith("/board")
      ? <Board />
      : <Admin />;

  createRoot(document.getElementById("root")!).render(v);
});
