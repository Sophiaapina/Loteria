import {useEffect,useState} from "react";
import {QRCodeSVG} from "qrcode.react";
import {sb,useGame} from "./supa";
const qc=()=>new URLSearchParams(location.search).get("c")||"";
const rpc=async(f:string,a:any)=>{const {error}=await sb.rpc(f,a);if(error)alert(error.message);};
const PH:any={lobby:"Sala de espera",duel:"¡DUELO!",play:"Turno",steal:"¡ROBO DE PUNTOS!",round_end:"Fin de ronda",finished:"¡Fin del juego!"};

export function Admin(){
  const [c,setC]=useState(qc()); const s=useGame(c); const {g,t=[],p=[],r=[],b}=s;
  const [qs,setQs]=useState<any[]>([]); const [ans,setAns]=useState<any[]>([]);
  const [f,setF]=useState({text:"",cat:"General",ans:""});
  const loadQs=async()=>setQs((await sb.from("questions").select("*").order("category")).data||[]);
  useEffect(()=>{loadQs();},[]);
  useEffect(()=>{ if(g?.question_id) sb.from("answers").select("*").eq("question_id",g.question_id).order("rank").then(x=>setAns(x.data||[])); else setAns([]);},[g?.question_id]);
  const create=async()=>{const {data,error}=await sb.rpc("create_game"); if(error) return alert(error.message);
    history.replaceState(0,"","?c="+data.code); setC(data.code);};
  const save=async()=>{
    const lines=f.ans.split("\n").map(l=>l.split("|")).filter(l=>l[0]&&+l[1]>=0).sort((a,b)=>+b[1]-+a[1]);
    if(!f.text||!lines.length) return alert("Escribe la pregunta y respuestas con formato: respuesta|puntos");
    const {data,error}=await sb.from("questions").insert({text:f.text,category:f.cat}).select().single(); if(error) return alert(error.message);
    await sb.from("answers").insert(lines.map((l,i)=>({question_id:data.id,text:l[0].trim(),points:+l[1],rank:i+1})));
    setF({...f,text:"",ans:""}); loadQs();};
  const toggle=async(q:any)=>{await sb.from("questions").update({active:!q.active}).eq("id",q.id);loadQs();};
  const del=async(q:any)=>{if(confirm("¿Eliminar?")){await sb.from("questions").delete().eq("id",q.id);loadQs();}};
  const link=(k:string)=>`${location.origin}${import.meta.env.BASE_URL}${k}?c=${c}`;
  const nm=(i:number)=>t[i-1]?.name; const who=(id:string)=>p.find((x:any)=>x.id===id)?.name;
  return <div className="w"><h1>🍍 100 Piñas Dijeron — Admin</h1>
  {!g?<button onClick={create}>Crear partida</button>:<>
  <div className="card row"><div><h2>Código: {g.code}</h2><div>Jugadores: <a href={link("play")}>{link("play")}</a></div>
    <div>Tablero (TV): <a href={link("board")} target="_blank">{link("board")}</a></div></div>
    <div><QRCodeSVG value={link("play")} size={130}/></div></div>
  <div className="card"><b>{PH[g.phase]}</b> · estado: {g.status} · ronda {g.round_no} · strikes {g.strikes} · puntos de ronda {g.round_points}
    {g.phase!=="lobby"&&<> · turno: {g.active_team?nm(g.active_team):"—"} / {who(g.current_player)||"—"}</>}
    {b&&<div>🔔 Último timbre: <b>{who(b.player_id)}</b></div>}
    <div><button className="y" onClick={()=>rpc("set_status",{g:g.id,s:g.status==="paused"?"playing":"paused"})}>{g.status==="paused"?"Reanudar":"Pausar"}</button></div></div>
  <div className="row">{t.map((x:any)=><div className="card" key={x.idx}>
    <input defaultValue={x.name} onBlur={e=>rpc("rename_team",{g:g.id,t:x.idx,n:e.target.value})}/>
    <h2>{x.score} pts</h2>
    <button onClick={()=>rpc("adjust_score",{g:g.id,t:x.idx,d:-10})}>-10</button><button onClick={()=>rpc("adjust_score",{g:g.id,t:x.idx,d:10})}>+10</button>
    <button className="y" disabled={g.phase==="lobby"} onClick={()=>rpc("set_turn",{g:g.id,t:x.idx})}>Dar turno</button>
    {p.filter((y:any)=>y.team_idx===x.idx).map((y:any)=><div key={y.id}>{y.turn_order+1}. {y.name}{y.connected?"":" (off)"}
      <button onClick={()=>rpc("set_team",{p:y.id,t:3-x.idx})}>↔</button></div>)}</div>)}</div>
  {g.phase==="lobby"?<div className="card"><h2>Conectados ({p.length})</h2>{p.map((y:any)=><span key={y.id}> {y.name} ·</span>)}
    <div><button disabled={p.length<2} onClick={()=>rpc("start_game",{g:g.id})}>Iniciar partida</button></div></div>:
  <div className="card"><h2>{g.question_text||"Elige una pregunta"}</h2>
    {ans.map(a=><div key={a.id}><button disabled={r.some((x:any)=>x.answer_id===a.id)||!["play","steal"].includes(g.phase)}
      onClick={()=>rpc("mark",{g:g.id,a:a.id})}>✔ {a.rank}. {a.text} ({a.points})</button></div>)}
    <button className="p" disabled={!["play","steal"].includes(g.phase)} onClick={()=>rpc("mark",{g:g.id,a:null})}>✘ Incorrecta</button></div>}
  <div className="card"><h2>Preguntas</h2>{qs.map(q=><div key={q.id}>[{q.category}] {q.text}
    <button disabled={!q.active||g.status==="finished"||g.phase==="lobby"&&false} onClick={()=>rpc("start_round",{g:g.id,q:q.id})}>Usar</button>
    <button className="y" onClick={()=>toggle(q)}>{q.active?"Desactivar":"Activar"}</button><button className="p" onClick={()=>del(q)}>🗑</button></div>)}</div></>}
  <div className="card"><h2>Nueva pregunta</h2><input placeholder="Pregunta" value={f.text} onChange={e=>setF({...f,text:e.target.value})}/>
    <input placeholder="Categoría" value={f.cat} onChange={e=>setF({...f,cat:e.target.value})}/>
    <textarea rows={6} placeholder={"Una por línea: respuesta|puntos\nTacos|42\nPizza|25"} value={f.ans} onChange={e=>setF({...f,ans:e.target.value})}/>
    <button onClick={save}>Guardar</button></div></div>;}

export function Play({uid}:{uid:string}){
  const [c,setC]=useState(qc()); const [n,setN]=useState(""); const [k,setK]=useState(c);
  const {g,t=[],p=[]}=useGame(c); const me=p.find((x:any)=>x.user_id===uid);
  const join=async()=>{const {error}=await sb.rpc("join_game",{p_code:k,p_name:n}); if(error) return alert(error.message); setC(k);};
  useEffect(()=>{ if(c&&!me&&g&&localStorage.getItem("n")) {} },[c]);
  if(!c||!me) return <div className="w"><h1>🍍 100 Piñas Dijeron</h1>
    <input placeholder="Código" inputMode="numeric" value={k} onChange={e=>setK(e.target.value)}/>
    <input placeholder="Tu nombre" value={n} onChange={e=>setN(e.target.value)}/><button onClick={join}>Entrar</button></div>;
  const on=g.status==="playing"&&((g.phase==="duel"&&g.duel_open)||(["play","steal"].includes(g.phase)&&g.current_player===me.id));
  return <div className="w"><h2>{me.name} — {me.team_idx?t[me.team_idx-1]?.name:"Esperando equipo…"}</h2>
    <div className="card">{t.map((x:any)=><b key={x.idx}> {x.name}: {x.score} · </b>)}<div>{g.status==="paused"?"⏸ Pausa":PH[g.phase]}
      {g.phase==="finished"&&` 🎉 Ganó ${t[g.winner_team-1]?.name}`}</div></div>
    <button className="big" disabled={!on} onClick={()=>rpc("buzz",{g:g.id})}>{on?"¡PULSA!":"Espera…"}</button></div>;}


export function Board(){
  const {g,t=[],r=[]}=useGame(qc());

  const playerUrl = g
    ? `${location.origin}${import.meta.env.BASE_URL}play?c=${g.code}`
    : "";

  if(!g) return (
    <div className="tv-screen">
      <h1>🍍 100 PIÑAS DIJERON</h1>
      <h2>Esperando partida...</h2>
    </div>
  );

  const slots=Array.from(
    {length:Math.max(g.slot_count,5)},
    (_,i)=>r.find((x:any)=>x.rank===i+1)||{n:i+1}
  );

  return <>
    <style>{`
      .tv-screen {
        min-height:100vh;
        box-sizing:border-box;
        padding:25px;
        background:radial-gradient(ellipse at top,#194d7c,#101c38 65%,#080e20);
        color:white;
        font-family:Arial,sans-serif;
        text-align:center;
        display:flex;
        flex-direction:column;
        gap:18px;
      }
      .tv-title {
        margin:0;
        font-size:clamp(2rem,4vw,4rem);
        color:#ffd447;
        font-weight:1000;
        text-shadow:0 4px #9b5410,0 0 25px #ffd44770;
      }
      .tv-subtitle {
        color:#b9d9ff;
        letter-spacing:6px;
        font-weight:bold;
      }
      .tv-layout {
        display:grid;
        grid-template-columns:minmax(0,1fr) 230px;
        gap:20px;
        flex:1;
      }
      .tv-main {
        display:flex;
        flex-direction:column;
        gap:16px;
        min-width:0;
      }
      .tv-phase {
        color:#ffd447;
        font-size:clamp(1.1rem,2vw,1.7rem);
        font-weight:900;
      }
      .tv-question {
        background:linear-gradient(135deg,#19538c,#102d58);
        border:3px solid #ffd447;
        border-radius:18px;
        padding:22px;
        font-size:clamp(1.4rem,3vw,2.8rem);
        font-weight:900;
        box-shadow:0 7px #08172e;
      }
      .tv-answers {
        display:grid;
        grid-template-columns:1fr 1fr;
        gap:12px;
        flex:1;
        align-content:center;
      }
      .tv-answer {
        min-height:65px;
        padding:12px 18px;
        display:flex;
        align-items:center;
        justify-content:space-between;
        gap:10px;
        background:linear-gradient(110deg,#19538c,#12345e);
        border:2px solid #65baff;
        border-radius:12px;
        font-size:clamp(1rem,2vw,1.7rem);
        font-weight:900;
        box-shadow:0 4px #08172e;
      }
      .tv-answer.hidden {
        color:#ffd447;
        background:#12345e;
      }
      .tv-points {
        color:#ffd447;
        font-size:1.3em;
      }
      .tv-strikes {
        color:#ff4653;
        font-size:clamp(2rem,4vw,3.5rem);
        font-weight:1000;
        letter-spacing:12px;
        min-height:45px;
      }
      .tv-scoreboard {
        display:grid;
        grid-template-columns:repeat(3,minmax(0,1fr));
        gap:12px;
      }
      .tv-team {
        padding:12px;
        background:linear-gradient(145deg,#fff,#dceaff);
        color:#102448;
        border-radius:14px;
        border-bottom:6px solid #ffd447;
      }
      .tv-team-name {
        font-size:clamp(.85rem,1.5vw,1.3rem);
        font-weight:900;
      }
      .tv-score {
        color:#123d75;
        font-size:clamp(2rem,4vw,3.5rem);
        font-weight:1000;
      }
      .tv-qr {
        background:white;
        color:#122345;
        border:3px solid #ffd447;
        border-radius:18px;
        padding:15px 10px;
        display:flex;
        flex-direction:column;
        align-items:center;
        justify-content:center;
        gap:12px;
        box-shadow:0 7px #08172e;
      }
      .tv-qr h3 {
        margin:0;
        color:#123d75;
        font-size:1.2rem;
      }
      .tv-code {
        font-size:1.8rem;
        font-weight:1000;
        letter-spacing:4px;
        color:#123d75;
        margin:0;
      }
      .tv-qr p {margin:0;font-weight:bold}
      .tv-footer {
        color:#a9c9ef;
        font-size:.85rem;
        letter-spacing:2px;
      }
      @media(max-width:760px) {
        .tv-layout {grid-template-columns:1fr}
        .tv-answers {grid-template-columns:1fr}
        .tv-qr {flex-direction:row;flex-wrap:wrap}
        .tv-scoreboard {grid-template-columns:1fr 1fr}
      }
    `}</style>

    <div className="tv-screen">
      <header>
        <h1 className="tv-title">🍍 100 PIÑAS DIJERON</h1>
        <div className="tv-subtitle">¡EL GRAN CONCURSO!</div>
      </header>

      <div className="tv-layout">
        <main className="tv-main">

          <div className="tv-phase">
            {PH[g.phase]}
            {g.active_team&&` · ${t[g.active_team-1]?.name||""}`}
            {g.phase==="finished"&&` 🎉 ¡GANÓ ${t[g.winner_team-1]?.name||""}!`}
          </div>

          <div className="tv-question">
            {g.phase==="lobby"
              ?"¡PREPÁRENSE PARA JUGAR!"
              :g.question_text}
          </div>

          {g.phase!=="lobby"&&<>
            <div className="tv-answers">
              {slots.map((s:any,i:number)=>(
                <div key={i} className={"tv-answer "+(s.text?"":"hidden")}>
                  <span>{s.text?s.text.toUpperCase():`RESPUESTA ${i+1}`}</span>
                  <span className="tv-points">{s.text?s.points:"?"}</span>
                </div>
              ))}
            </div>

            <div className="tv-strikes">
              {"✖ ".repeat(g.strikes)}
            </div>
          </>}

          <div className="tv-scoreboard">
            {t.map((x:any)=>(
              <div className="tv-team" key={x.idx}>
                <div className="tv-team-name">🏆 {x.name}</div>
                <div className="tv-score">{x.score}</div>
                <div>PUNTOS</div>
              </div>
            ))}

            <div className="tv-team">
              <div className="tv-team-name">⭐ RONDA</div>
              <div className="tv-score">{g.round_points}</div>
              <div>PUNTOS</div>
            </div>
          </div>
        </main>

        <aside className="tv-qr">
          <h3>📱 ¡ÚNETE AL JUEGO!</h3>

          <QRCodeSVG
            value={playerUrl}
            size={180}
            bgColor="#ffffff"
            fgColor="#102448"
            level="H"
            includeMargin
          />

          <p>Escanea para entrar</p>
          <p className="tv-code">{g.code}</p>
          <p>CÓDIGO DE LA SALA</p>
        </aside>
      </div>

      <footer className="tv-footer">
        🍍 100 PIÑAS DIJERON · ¿CUÁL SERÁ LA RESPUESTA MÁS POPULAR?
      </footer>
    </div>
  </>;
}
