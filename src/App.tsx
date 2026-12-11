import {useEffect,useState,useRef} from "react";
import {QRCodeSVG} from "qrcode.react";
import {sb,useGame} from "./supa";
import FinalShow from "./FinalShow";
import {createGameAudio} from "./audio";
const qc=()=>new URLSearchParams(location.search).get("c")||"";
const rpc=async(f:string,a:any)=>{const {error}=await sb.rpc(f,a);if(error)alert(error.message);};
const resizeSelfie=(file:File)=>new Promise<Blob>((resolve,reject)=>{
  const image=new Image(),objectUrl=URL.createObjectURL(file);
  image.onload=()=>{
    const size=512,canvas=document.createElement("canvas");
    canvas.width=size;canvas.height=size;
    const ctx=canvas.getContext("2d");
    if(!ctx){URL.revokeObjectURL(objectUrl);reject(new Error("No se pudo procesar la foto"));return;}
    const side=Math.min(image.naturalWidth,image.naturalHeight);
    ctx.drawImage(image,(image.naturalWidth-side)/2,(image.naturalHeight-side)/2,side,side,0,0,size,size);
    URL.revokeObjectURL(objectUrl);
    canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("No se pudo preparar la foto")),"image/jpeg",.84);
  };
  image.onerror=()=>{URL.revokeObjectURL(objectUrl);reject(new Error("No se pudo abrir la imagen"));};
  image.src=objectUrl;
});
const PH:any={lobby:"Sala de espera",question:"Pregunta en pantalla",captain_vote:"Votación de capitanes",duel:"¡DUELO!",play:"Turno",steal:"¡ROBO DE PUNTOS!",round_end:"Fin de ronda",finished:"¡Fin del juego!"};


function FullscreenButton({className="admin-button"}:{className?:string}) {
  const [active,setActive]=useState(!!document.fullscreenElement);
  useEffect(()=>{
    const sync=()=>setActive(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange",sync);
    return()=>document.removeEventListener("fullscreenchange",sync);
  },[]);
  const toggle=async()=>{
    try{
      if(document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    }catch(error){
      alert("No se pudo activar la pantalla completa. Inténtalo de nuevo desde el botón.");
    }
  };
  return <button type="button" className={className} onClick={toggle}>
    {active?"⤢ Salir de pantalla completa":"⛶ Pantalla completa"}
  </button>;
}

export function Admin(){
  const [c,setC]=useState(qc());
  const {g,t=[],p=[],r=[],b,c:captains=[],v:votes=[]}=useGame(c);
  const [qs,setQs]=useState<any[]>([]);
  const [ans,setAns]=useState<any[]>([]);
  const [f,setF]=useState({text:"",cat:"General",ans:""});
  const [editingQ,setEditingQ]=useState<any>(null);
  const [questionSearch,setQuestionSearch]=useState("");
  const [roundLimit,setRoundLimit]=useState(5);

  const sendShowSound=async(kind:string)=>{
    const {error}=await sb.rpc("broadcast_sound",{g:g.id,k:kind});
    if(error)alert(error.message);
  };

  const startGame=async()=>{
    if(!confirm("¿Todos los participantes están listos? Al iniciar se abrirá la votación de capitanes en sus teléfonos."))return;
    const {error:e1}=await sb.rpc("set_round_limit",{g:g.id,n:roundLimit});
    if(e1)return alert(e1.message);
    const {error:e2}=await sb.rpc("start_game",{g:g.id});
    if(e2)return alert(e2.message);
  };

  const loadQs=async()=>{
    setQs((await sb.from("questions").select("*").order("category")).data||[]);
  };

  useEffect(()=>{loadQs();},[]);

  useEffect(()=>{
    if(g?.question_id){
      sb.from("answers").select("*").eq("question_id",g.question_id).order("rank")
        .then(x=>setAns(x.data||[]));
    }else setAns([]);
  },[g?.question_id]);

  const create=async()=>{
    const {data,error}=await sb.rpc("create_game");
    if(error)return alert(error.message);
    history.replaceState(0,"","?c="+data.code);
    setC(data.code);
  };

  const save=async()=>{
    const lines=f.ans.split("\n").map(l=>l.split("|"))
      .filter(l=>l[0]?.trim()&&Number.isFinite(Number(l[1]))&&Number(l[1])>=0)
      .sort((a,b)=>+b[1]-+a[1]);
    if(!f.text.trim()||!lines.length)
      return alert("Escribe la pregunta y respuestas con formato: respuesta|puntos");
    const {error}=await sb.rpc("save_question",{
      p_question_id:editingQ?.id||null,p_text:f.text.trim(),
      p_category:f.cat.trim()||"General",
      p_answers:lines.map(l=>({text:l[0].trim(),points:Number(l[1])}))
    });
    if(error)return alert(error.message);
    setF({text:"",cat:"General",ans:""});setEditingQ(null);
    await loadQs();alert(editingQ?"¡Pregunta actualizada!":"¡Pregunta guardada!");
  };

  const editQuestion=async(q:any)=>{
    const {data,error}=await sb.from("answers").select("*").eq("question_id",q.id).order("rank");
    if(error)return alert(error.message);
    setEditingQ(q);
    setF({text:q.text,cat:q.category||"General",ans:(data||[]).map((a:any)=>a.text+"|"+a.points).join("\n")});
    document.getElementById("question-editor")?.scrollIntoView({behavior:"smooth"});
  };

  const exportQuestions=async()=>{
    const {data,error}=await sb.from("questions").select("id,text,category,active,answers(*)").order("category");
    if(error)return alert(error.message);
    const rows=["question,category,answer,points,active"];
    (data||[]).forEach((q:any)=>(q.answers||[]).sort((a:any,b:any)=>a.rank-b.rank).forEach((a:any)=>{
      const cell=(v:any)=>'"'+String(v??"").replace(/"/g,'""')+'"';
      rows.push([q.text,q.category,a.text,a.points,q.active].map(cell).join(","));
    }));
    const blob=new Blob(["\uFEFF"+rows.join("\r\n")],{type:"text/csv;charset=utf-8"});
    const url=URL.createObjectURL(blob);const a=document.createElement("a");
    a.href=url;a.download="100-pinas-preguntas.csv";a.click();URL.revokeObjectURL(url);
  };

  const importQuestions=(event:any)=>{
    const file=event.target.files?.[0];if(!file)return;
    const reader=new FileReader();
    reader.onload=async()=>{
      const lines=String(reader.result||"").split(/\r?\n/).filter(Boolean);
      const parse=(line:string)=>{const out:string[]=[];let value="",quoted=false;
        for(let i=0;i<line.length;i++){const ch=line[i];if(ch==='"'&&line[i+1]==='"'){value+='"';i++;}
          else if(ch==='"')quoted=!quoted;else if(ch===","&&!quoted){out.push(value);value="";}else value+=ch;}
        out.push(value);return out;};
      const grouped=new Map<string,any>();
      lines.slice(1).map(parse).forEach(row=>{const [question,category,answer,points]=row;
        if(!question||!answer||!Number.isFinite(Number(points)))return;
        const key=question+"\u0000"+(category||"General");
        if(!grouped.has(key))grouped.set(key,{question,category:category||"General",answers:[]});
        grouped.get(key).answers.push({text:answer,points:Number(points)});
      });
      let saved=0;
      for(const item of grouped.values()){
        const {error}=await sb.rpc("save_question",{p_question_id:null,p_text:item.question,p_category:item.category,p_answers:item.answers});
        if(error){alert("Se importaron "+saved+" preguntas. Error: "+error.message);await loadQs();return;}
        saved++;
      }
      await loadQs();alert("Importación terminada: "+saved+" preguntas.");event.target.value="";
    };
    reader.readAsText(file,"UTF-8");
  };

  const toggle=async(q:any)=>{
    await sb.from("questions").update({active:!q.active}).eq("id",q.id);
    loadQs();
  };

  const del=async(q:any)=>{
    if(confirm("¿Eliminar esta pregunta?")){
      await sb.from("questions").delete().eq("id",q.id);
      loadQs();
    }
  };

  const link=(k:string)=>
    `${location.origin}${import.meta.env.BASE_URL}${k}?c=${c}`;

  const nm=(i:number)=>t[i-1]?.name;
  const who=(id:string)=>p.find((x:any)=>x.id===id)?.name;

  return <div className="admin">
    <style>{`
      .admin{
        min-height:100vh;
        padding:24px;
        color:#f5f0df;
        background:radial-gradient(ellipse at top,#183d70 0%,#09172d 55%,#050c19 100%);
        font-family:Arial,sans-serif;
        box-sizing:border-box;
      }
      .admin *{box-sizing:border-box}
      .admin .admin-wrap{max-width:1150px;margin:auto}
      .admin .admin-header{
        display:flex;justify-content:space-between;align-items:center;
        flex-wrap:wrap;gap:16px;margin-bottom:28px;
      }
      .admin .admin-brand{font-size:clamp(22px,4vw,34px);font-weight:1000;color:#f4c95d}
      .admin .admin-sub{color:#a9bdd8;font-size:13px;margin-top:6px}
      .admin .admin-card{
        background:linear-gradient(145deg,rgba(28,55,91,.96),rgba(13,29,53,.98));
        border:1px solid rgba(244,201,93,.25);
        border-radius:18px;padding:22px;margin-bottom:18px;
        box-shadow:0 12px 30px #0003;
        min-width:0;
      }
      .admin h2{color:#f4c95d;margin:0 0 16px;font-size:21px}
      .admin h3{color:#fff;margin:8px 0}
      .admin .admin-grid{
        display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));
        gap:16px;margin-bottom:18px;
      }
      .admin .admin-row{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}
      .admin .admin-button{
        border:0;border-radius:10px;padding:12px 17px;margin:5px 5px 5px 0;
        background:#244e7e;color:white;font-weight:800;cursor:pointer;
        transition:transform .15s,filter .15s;font-size:14px;
      }
      .admin .admin-button:hover{filter:brightness(1.2);transform:translateY(-1px)}
      .admin .admin-button:disabled{opacity:.35;cursor:not-allowed;transform:none}
      .admin .gold{background:linear-gradient(135deg,#f5d779,#c18b29);color:#18243a}
      .admin .red{background:#a83c4b}
      .admin .green{background:#247c62}
      .admin input,.admin textarea{
        width:100%;padding:13px 14px;border-radius:10px;
        border:1px solid #526987;background:#091a31;color:white;
        margin:6px 0 12px;font:inherit;outline:none;
      }
      .admin input:focus,.admin textarea:focus{border-color:#f4c95d}
      .admin label{font-size:13px;color:#b9c9dd;font-weight:700}
      .admin .muted{color:#a9bdd8;font-size:13px}
      .admin .room-code{font-size:clamp(30px,6vw,48px);font-weight:1000;color:#f4c95d;letter-spacing:5px}
      .admin .qr-box{background:white;padding:12px;border-radius:14px;display:inline-flex}
      .admin .admin-link{display:block;color:#b9d9ff;overflow-wrap:anywhere;font-size:13px;margin:8px 0}
      .admin .stat{
        background:#0a1c34;border:1px solid #345273;border-radius:12px;
        padding:14px;flex:1;min-width:110px;
      }
      .admin .stat strong{display:block;color:#f4c95d;font-size:23px;margin-top:5px}
      .admin .team-score{font-size:34px;color:#f4c95d;font-weight:1000}
      .admin .player-line{
        display:flex;justify-content:space-between;align-items:center;gap:8px;
        border-bottom:1px solid #ffffff18;padding:9px 0;
      }
      .admin .answer-button{width:100%;text-align:left;margin:5px 0;padding:15px}
      .admin .question-line{
        display:flex;align-items:center;justify-content:space-between;gap:10px;
        flex-wrap:wrap;border-bottom:1px solid #ffffff18;padding:12px 0;
      }
      .admin .pill{
        display:inline-block;background:#203f62;color:#f4d783;
        border-radius:30px;padding:5px 10px;font-size:12px;font-weight:800;
      }
      @media(max-width:600px){
        .admin{padding:14px}
        .admin .admin-card{padding:16px}
        .admin .admin-header{align-items:flex-start}
        .admin .admin-row{align-items:flex-start}
        .admin .admin-button{padding:12px;font-size:13px}
        .admin .qr-box{margin:auto}
      }
    `}
      /* Ajuste de escritorio: más información útil en el primer vistazo, sin aplastar el contenido. */
      @media (min-width:900px) and (max-height:1100px){
        .admin{padding:12px}
        .admin .admin-wrap{max-width:1600px}
        .admin .admin-header{margin-bottom:10px;gap:8px}
        .admin .admin-card{padding:14px;margin-bottom:10px;border-radius:14px}
        .admin h2{font-size:18px;margin-bottom:10px}
        .admin h3{margin:5px 0}
        .admin .admin-grid{gap:9px;margin-bottom:10px}
        .admin .admin-row{gap:8px}
        .admin .admin-button{padding:8px 11px;margin:3px 3px 3px 0;font-size:12px}
        .admin .stat{padding:9px;min-width:90px}
        .admin .stat strong{font-size:19px}
        .admin .answer-button{padding:9px 11px;margin:3px 0}
        .admin .player-line{padding:5px 0}
        .admin .question-line{padding:8px 0;gap:7px}
        .admin input,.admin textarea{padding:9px 11px;margin:4px 0 8px}
        .admin textarea{min-height:105px}
        .admin .room-code{font-size:34px}
        .admin .qr-box{padding:7px}
        .admin .admin-card section{padding:10px!important;margin:8px 0!important}
      }
      @media (min-width:1200px) and (max-height:900px){
        .admin{padding:8px}
        .admin .admin-card{padding:10px;margin-bottom:7px}
        .admin .admin-header{margin-bottom:6px}
        .admin .admin-grid{gap:7px;margin-bottom:7px}
        .admin .admin-button{padding:6px 9px;font-size:11px}
        .admin .muted{font-size:11px}
        .admin .stat{padding:7px}
      }
</style>

    <div className="admin-wrap">
      <header className="admin-header">
        <div>
          <div className="admin-brand">🍍 100 PIÑAS DIJERON</div>
          <div className="admin-sub">CENTRO DE CONTROL · ADMINISTRACIÓN</div>
        </div>
        <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}><span className="pill">PANEL DEL PRESENTADOR</span><FullscreenButton/></div>
      </header>

      {!g?
        <section className="admin-card" style={{textAlign:"center",padding:"55px 20px"}}>
          <div style={{fontSize:65}}>🎤</div>
          <h2>¡Que comience el juego!</h2>
          <p className="muted">Crea una sala para que los participantes puedan unirse.</p>
          <button className="admin-button gold" style={{fontSize:18,padding:"17px 35px"}} onClick={create}>
            🍍 Crear nueva partida
          </button>
        </section>
      :
      <>
        <section className="admin-card">
          <div className="admin-row">
            <div>
              <div className="muted">CÓDIGO DE LA SALA</div>
              <div className="room-code">{g.code}</div>
              <div className="muted">Comparte este código con los participantes</div>
            </div>
            <div className="qr-box">
              <QRCodeSVG value={link("play")} size={130}/>
            </div>
          </div>
          <div style={{marginTop:18}}>
            <b>📱 Acceso de jugadores</b>
            <a className="admin-link" href={link("play")} target="_blank">{link("play")}</a>
            <button className="admin-button" onClick={()=>navigator.clipboard.writeText(link("play"))}>Copiar enlace</button>
            <b style={{display:"block",marginTop:12}}>📺 Pantalla de TV</b>
            <a className="admin-link" href={link("board")} target="_blank">{link("board")}</a>
            <button className="admin-button" onClick={()=>window.open(link("board"),"_blank")}>Abrir tablero</button>
          </div>
        </section>

        <section className="admin-card">
          <div className="admin-row">
            <h2>🎮 Estado de la partida</h2>
            <span className="pill">{PH[g.phase]}</span>
          </div>
          <div className="admin-grid">
            <div className="stat"><span className="muted">Estado</span><strong style={{fontSize:18}}>{g.status==="paused"?"Pausada":g.status==="finished"?"Finalizada":"En juego"}</strong></div>
            <div className="stat"><span className="muted">Ronda</span><strong>{g.round_no}</strong></div>
            <div className="stat"><span className="muted">Strikes</span><strong>{g.strikes} ✘</strong></div>
            <div className="stat"><span className="muted">Puntos de ronda</span><strong>{g.round_points}</strong></div>
          </div>
          <section style={{padding:16,margin:"14px 0",background:"#102744",border:"1px solid #45617f",borderRadius:14}}>
            <h3 style={{marginTop:0}}>📺 Control de pantallas de TV</h3>
            <p className="muted">Estos controles solo cambian la pantalla grande. Tu panel de administrador permanece igual y puedes seguir validando respuestas, registrando errores y controlando la partida.</p>
            <div style={{display:"flex",flexWrap:"wrap",gap:8}}>
              <button className="admin-button" disabled={g.status!=="lobby"||g.tv_screen==="waiting"}
                onClick={()=>rpc("set_tv_screen",{g:g.id,s:"waiting"})}>📲 Mostrar QR / sala de espera</button>
              <button className="admin-button" disabled={g.status!=="lobby"||g.tv_screen==="rules"}
                onClick={()=>rpc("set_tv_screen",{g:g.id,s:"rules"})}>📖 Mostrar reglas</button>
              {g.phase==="captain_vote"&&captains.length<2&&
                <button className="admin-button" disabled={g.tv_screen==="vote"}
                  onClick={()=>rpc("set_tv_screen",{g:g.id,s:"vote"})}>🗳️ Mostrar votación</button>}
              {g.phase==="captain_vote"&&captains.length>=2&&<>
                <button className="admin-button" disabled={g.tv_screen==="captains"}
                  onClick={()=>rpc("set_tv_screen",{g:g.id,s:"captains"})}>👑 Mostrar capitanes</button>
                <button className="admin-button gold" onClick={()=>rpc("close_captain_vote",{g:g.id})}>🔒 Cerrar votación y revelar capitanes</button>
              </>}
              <button className="admin-button" disabled={!g.question_id||g.tv_screen==="question"}
                onClick={()=>rpc("set_tv_screen",{g:g.id,s:"question"})}>🎯 Mostrar pregunta</button>
              {g.phase==="question"&&g.round_no>1&&
                <button className="admin-button gold" onClick={()=>rpc("start_round_duel",{g:g.id})}>⚔️ Iniciar duelo · capitanes sorteados</button>}
              {g.phase==="duel"&&
                <button className="admin-button" disabled={g.tv_screen==="game"}
                  onClick={()=>rpc("set_tv_screen",{g:g.id,s:"game"})}>⚔️ Mostrar duelo</button>}
              {g.phase==="play"&&
                <button className="admin-button" disabled={g.tv_screen==="game"}
                  onClick={()=>rpc("set_tv_screen",{g:g.id,s:"game"})}>🎮 Mostrar concurso / turno</button>}
              {g.phase==="steal"&&
                <button className="admin-button gold" disabled={g.tv_screen==="game"}
                  onClick={()=>rpc("set_tv_screen",{g:g.id,s:"game"})}>🚨 Mostrar robo de puntos</button>}
              {g.phase==="round_end"&&
                <button className="admin-button" disabled={g.tv_screen==="game"}
                  onClick={()=>rpc("set_tv_screen",{g:g.id,s:"game"})}>📊 Mostrar resultados de ronda</button>}
              {g.phase==="finished"&&
                <button className="admin-button gold" disabled={g.tv_screen==="game"}
                  onClick={()=>rpc("set_tv_screen",{g:g.id,s:"game"})}>🏆 Mostrar pantalla final</button>}
            </div>
            <p className="muted" style={{marginBottom:0,marginTop:12}}>
              Pantalla actual: <b>{{waiting:"QR / Sala de espera",rules:"Reglas",vote:"Votación",captains:"Revelación de capitanes",question:"Pregunta",game:g.phase==="steal"?"Robo de puntos":g.phase==="round_end"?"Resultados de ronda":g.phase==="finished"?"Final del concurso":g.phase==="duel"?"Duelo":"Concurso"}[g.tv_screen]||g.tv_screen}</b>
              {g.phase==="captain_vote"&&captains.length<2?" · Esperando que ambos equipos terminen de votar.":""}
            </p>
          </section>
          {g.phase!=="lobby"&&<p>🎯 Turno: <b>{g.active_team?nm(g.active_team):"—"}</b> · {who(g.current_player)||"—"}</p>}
          {g.phase==="captain_vote"&&<div style={{padding:14,background:"#102744",borderRadius:12}}>
            <h3>🗳️ Votación de capitanes</h3>
            {t.map((team:any)=>{
              const total=p.filter((x:any)=>x.team_idx===team.idx).length;
              const count=votes.filter((x:any)=>x.team_idx===team.idx).length;
              const captain=captains.find((x:any)=>x.team_idx===team.idx);
              return <p key={team.idx}><b>{team.name}:</b> {captain?`👑 ${who(captain.player_id)} · ${captain.vote_count} votos${captain.tie_broken?" · desempate aleatorio":""}`:`${count}/${total} votos recibidos`}</p>;
            })}
          </div>}
          {g.phase==="duel"&&<div style={{padding:14,background:"#102744",borderRadius:12}}>
            <h3>⚔️ Duelo de capitanes</h3>
            {captains.map((x:any)=><p key={x.team_idx}>Equipo {x.team_idx}: <b>{who(x.player_id)||"Capitán"}</b></p>)}
            {g.duel_open?<p className="muted">Esperando el timbre de uno de los capitanes…</p>:<p>Elige qué equipo jugará después del duelo.</p>}
            {!g.duel_open&&b?.round_no===g.round_no&&t.map((team:any)=>
              <button className="admin-button gold" key={team.idx}
                onClick={()=>rpc("set_turn",{g:g.id,t:team.idx})}>Dar turno a {team.name}</button>
            )}
          </div>}
          {b&&<p>🔔 Último timbre: <b>{who(b.player_id)||"Jugador"}</b></p>}
          {["lobby","round_end","question"].includes(g.phase)&&g.status==="playing"&&(
            <div style={{margin:"12px 0",padding:14,borderRadius:12,background:"#102744"}}>
              <b>⭐ Multiplicador de la ronda</b><p className="muted">Se aplica al cerrar la ronda.</p>
              {[1,2,3].map((m:number)=><button key={m} className={"admin-button "+((g.round_multiplier||1)===m?"gold":"")}
                onClick={()=>rpc("set_round_multiplier",{g:g.id,m})}>{m}× {m===1?"Normal":m===2?"Doble":"Triple"}</button>)}
            </div>
          )}
          <button className="admin-button gold" onClick={()=>rpc("set_status",{g:g.id,s:g.status==="paused"?"playing":"paused"})}>
            {g.status==="paused"?"▶ Reanudar partida":"⏸ Pausar partida"}
          </button>
          {g.status!=="finished"&&g.round_no>0&&
            <button className="admin-button red" style={{marginTop:10}} onClick={()=>{
              if(confirm("¿Finalizar la partida y comenzar el video final?"))rpc("finish_game",{g:g.id});
            }}>🏁 Finalizar partida y comenzar video</button>}

        </section>

        <section className="admin-card">
          <div className="admin-row">
            <h2>🔊 Cabina de sonidos</h2>
            <span className="pill">CONTROL DE TV</span>
          </div>
          <p className="muted">Estos efectos se reproducen en la pantalla grande. Activa primero el sonido desde la TV.</p>
          <div className="admin-grid">
            {[
              ["applause","👏 Aplausos"],["fanfare","🎺 Fanfarrias"],["suspense","😬 Suspenso"],
              ["drum","🥁 Redoble"],["teamIntro","🏆 Entrada de equipos"],["captainIntro","👑 Entrada de capitanes"],["duelIntro","⚔️ Inicio del duelo"],
              ["answer","✨ Respuesta correcta"],["strike","❌ Error / X"],["steal","🚨 Robo de puntos"],
              ["roundEnd","🏁 Fin de ronda"],["laugh","😂 Risas"],["victory","🏆 Victoria"]
            ].map(([kind,label])=><button key={kind} className="admin-button" onClick={()=>sendShowSound(kind)}>{label}</button>)}
          </div>
        </section>

        <h2>🏆 Equipos y puntuaciones</h2>
        <div className="admin-grid">
          {t.map((x:any)=><section className="admin-card" key={x.idx}>
            <span className="pill">EQUIPO {x.idx}</span>
            <input aria-label={"Nombre del equipo "+x.idx} defaultValue={x.name}
              onBlur={e=>rpc("rename_team",{g:g.id,t:x.idx,n:e.target.value})}/>
            <div className="team-score">{x.score} <small style={{fontSize:15}}>PTS</small></div>
            <div>
              <button className="admin-button red" onClick={()=>rpc("adjust_score",{g:g.id,t:x.idx,d:-10})}>−10</button>
              <button className="admin-button green" onClick={()=>rpc("adjust_score",{g:g.id,t:x.idx,d:10})}>+10</button>
            </div>
            {g.phase==="duel"&&!g.duel_open&&b?.round_no===g.round_no&&
              <button className="admin-button gold" onClick={()=>rpc("set_turn",{g:g.id,t:x.idx})}>Dar turno a este equipo</button>}
            <h3>Participantes</h3>
            {p.filter((y:any)=>y.team_idx===x.idx).map((y:any)=>
              <div className="player-line" key={y.id}>
                <span>{y.turn_order+1}. {y.name} {y.connected?"🟢":"⚪"}</span>
                <button className="admin-button" onClick={()=>rpc("set_team",{p:y.id,t:3-x.idx})}>↔ Cambiar</button>
              </div>
            )}
          </section>)}
        </div>

        {g.phase==="lobby"?
          <section className="admin-card">
            <h2>👥 Sala de espera</h2>
            <p className="muted">Participantes conectados: {p.length}</p>
            {p.map((y:any)=><span className="pill" key={y.id} style={{margin:4}}>{y.name}</span>)}
            <div style={{marginTop:18}}>
              {g.status==="lobby"&&<>
                <label>NÚMERO DE RONDAS</label>
                <input type="number" min="1" max="20" value={roundLimit}
                  onChange={e=>setRoundLimit(Math.max(1,Math.min(20,Number(e.target.value)||1)))}/>
                <button className="admin-button gold" disabled={p.length<2} onClick={startGame}>
                  🚀 Iniciar partida
                </button>
                {p.length<2&&<p className="muted">Se necesitan al menos 2 jugadores.</p>}
              </>}
              {g.status==="playing"&&<p className="muted">Partida iniciada. Selecciona una pregunta del banco para comenzar la primera ronda.</p>}
            </div>
          </section>
        :
          <section className="admin-card">
            <h2>🎯 {g.question_text||"Elige una pregunta"}</h2>
            <p className="muted">Selecciona una respuesta cuando el equipo la adivine.</p>
            {ans.map((a:any)=>
              <button className="admin-button answer-button" key={a.id}
                disabled={r.some((x:any)=>x.answer_id===a.id)||!["play","steal"].includes(g.phase)}
                onClick={()=>rpc("mark",{g:g.id,a:a.id})}>
                ✔ {a.rank}. {a.text} <span style={{float:"right",color:"#f4c95d"}}>{a.points} pts</span>
                {r.some((x:any)=>x.answer_id===a.id)?" · REVELADA":""}
              </button>
            )}
            <button className="admin-button red" disabled={!["play","steal"].includes(g.phase)}
              onClick={()=>rpc("mark",{g:g.id,a:null})}>✘ Respuesta incorrecta</button>
          </section>
        }

        <section className="admin-card">
          <h2>📚 Banco de preguntas</h2>
          <p className="muted">{qs.length} preguntas registradas</p>
          <div className="admin-row" style={{marginBottom:12}}>
            <input placeholder="🔎 Buscar por pregunta o categoría" value={questionSearch}
              onChange={e=>setQuestionSearch(e.target.value)} style={{maxWidth:520}}/>
            <div>
              <button className="admin-button" onClick={exportQuestions}>⬇ Exportar CSV</button>
              <label className="admin-button" style={{display:"inline-block",cursor:"pointer"}}>
                ⬆ Importar CSV<input type="file" accept=".csv,text/csv" onChange={importQuestions} style={{display:"none"}}/>
              </label>
            </div>
          </div>
          {qs.filter((q:any)=>(q.text+" "+q.category).toLowerCase().includes(questionSearch.toLowerCase())).map(q=>
            <div className="question-line" key={q.id}>
              <div style={{flex:"1 1 200px"}}>
                <span className="pill">{q.category}</span>
                <div style={{marginTop:7}}>{q.text}</div>
                <span className="muted">{q.active?"Activa":"Desactivada"}</span>
              </div>
              <div>
                <button className="admin-button gold" disabled={!q.active||g.status!=="playing"||!((g.phase==="captain_vote"&&g.round_no===0&&g.tv_screen==="captains")||g.phase==="round_end"||g.phase==="lobby")}
                  onClick={()=>rpc("prepare_round",{g:g.id,q:q.id})}>{g.phase==="captain_vote"?"🎯 Mostrar primera pregunta":"Mostrar pregunta"}</button>
                <button className="admin-button" onClick={()=>editQuestion(q)}>✏️ Editar</button>
                <button className="admin-button" onClick={()=>toggle(q)}>{q.active?"Desactivar":"Activar"}</button>
                <button className="admin-button red" onClick={()=>del(q)}>🗑</button>
              </div>
            </div>
          )}
        </section>
      </>
      }

      <section className="admin-card" id="question-editor">
        <h2>{editingQ?"✏️ Editar pregunta":"➕ Crear nueva pregunta"}</h2>
        <label>Pregunta</label>
        <input placeholder="Ej. ¿Cuál es la comida favorita de México?" value={f.text}
          onChange={e=>setF({...f,text:e.target.value})}/>
        <label>Categoría</label>
        <input placeholder="Ej. Cultura general" value={f.cat}
          onChange={e=>setF({...f,cat:e.target.value})}/>
        <label>Respuestas y puntos</label>
        <textarea rows={7} placeholder={"Una respuesta por línea: respuesta|puntos\nTacos|42\nPizza|25\nHamburguesa|18"}
          value={f.ans} onChange={e=>setF({...f,ans:e.target.value})}/>
        <p className="muted">Las respuestas se ordenan automáticamente de mayor a menor puntuación.</p>
        <button className="admin-button gold" onClick={save}>💾 {editingQ?"Guardar cambios":"Guardar pregunta"}</button>
        {editingQ&&<button className="admin-button" onClick={()=>{setEditingQ(null);setF({text:"",cat:"General",ans:""});}}>Cancelar edición</button>}
      </section>
    </div>
  </div>;
}


export function Play({uid}:{uid:string}){
  const [c,setC]=useState(qc());
  const [n,setN]=useState("");
  const [selfieFile,setSelfieFile]=useState<File|null>(null);
  const [selfiePreview,setSelfiePreview]=useState("");

  const [uploadingSelfie,setUploadingSelfie]=useState(false);
  const [k,setK]=useState(c);
  const {g,t=[],p=[],c:captains=[],v:votes=[]}=useGame(c);
  const me=p.find((x:any)=>x.user_id===uid);
  const myCaptain=captains.find((x:any)=>x.player_id===me?.id);
  const myVote=votes.find((x:any)=>x.voter_id===me?.id);
  const myTeamCaptain=captains.find((x:any)=>x.team_idx===me?.team_idx);
  const [phoneSound,setPhoneSound]=useState(false);
  const [noiseFeedback,setNoiseFeedback]=useState(false);
  const [reactionFeedback,setReactionFeedback]=useState("");
  const phoneAudio=useRef<ReturnType<typeof createGameAudio>|null>(null);
  const previousPhonePhase=useRef<string|null>(null);

  const phoneTone=(kind:string)=>phoneAudio.current?.play(kind);
  const sendReaction=async(reaction:string)=>{
    if(!g?.id)return;
    const {data,error}=await sb.rpc("send_reaction",{g:g.id,reaction});
    if(error){alert("No se pudo enviar la reacción: "+error.message);return;}
    if(data!==true){alert("Las reacciones están disponibles cuando la partida está en curso y ya entraste como jugador.");return;}
    setReactionFeedback(reaction);
    window.setTimeout(()=>setReactionFeedback(current=>current===reaction?"":current),700);
  };

  const enablePhoneSound=async()=>{
    try{
      if(!phoneAudio.current)phoneAudio.current=createGameAudio();
      await phoneAudio.current.enable();
      setPhoneSound(true);
      phoneTone("start");
    }catch{
      alert("No se pudo activar el sonido en este navegador.");
    }
  };

  useEffect(()=>{
    if(!g)return;
    if(previousPhonePhase.current===null){
      previousPhonePhase.current=g.phase;
      return;
    }
    if(g.phase!==previousPhonePhase.current){
      if(g.phase==="steal"&&me?.team_idx!==g.active_team&&phoneSound){
        phoneTone("steal");
      }
      previousPhonePhase.current=g.phase;
    }
  },[g?.phase,g?.active_team,me?.team_idx,phoneSound]);

  const uploadSelfie=async(event:any)=>{
    const file=event.target.files?.[0] as File|undefined;
    event.target.value="";
    if(!file)return;
    if(!file.type.startsWith("image/"))return alert("Selecciona una imagen.");
    if(file.size>8*1024*1024)return alert("La foto debe pesar menos de 8 MB.");
    if(!me||!g?.id)return alert("Primero entra a la partida.");
    setUploadingSelfie(true);
    try{
      const photo=await resizeSelfie(file);
      const path=`${uid}/${g.id}/avatar.jpg`;
      const {error:uploadError}=await sb.storage.from("player-avatars").upload(path,photo,{upsert:true,contentType:"image/jpeg",cacheControl:"3600"});
      if(uploadError)throw uploadError;
      const {data}=sb.storage.from("player-avatars").getPublicUrl(path);
      const photoUrl=data.publicUrl+"?v="+Date.now();
      const {error:saveError}=await sb.rpc("set_player_avatar",{g:g.id,p_url:photoUrl});
      if(saveError)throw saveError;
    }catch(error:any){
      alert("No se pudo guardar tu selfie: "+(error?.message||"inténtalo de nuevo"));
    }finally{setUploadingSelfie(false);}
  };

  const join=async()=>{
    if(!k.trim()||!n.trim()) return alert("Escribe el código y tu nombre");
    if(selfieFile&&selfieFile.size>8*1024*1024)return alert("La foto debe pesar menos de 8 MB.");
    if(selfieFile&&!selfieFile.type.startsWith("image/"))return alert("Selecciona una imagen válida.");
    setUploadingSelfie(true);
    let joined=false;
    try{
      const {data:game,error:gameError}=await sb.from("games").select("id").eq("code",k.trim()).maybeSingle();
      if(gameError)throw gameError;
      if(!game)return alert("No encontramos esa sala. Revisa el código.");
      const {error}=await sb.rpc("join_game",{p_code:k.trim(),p_name:n.trim()});
      if(error)throw error;
      joined=true;
      setC(k.trim());
      if(selfieFile){
        const photo=await resizeSelfie(selfieFile);
        const path=`${uid}/${game.id}/avatar.jpg`;
        const {error:uploadError}=await sb.storage.from("player-avatars").upload(path,photo,{upsert:true,contentType:"image/jpeg",cacheControl:"3600"});
        if(uploadError)throw uploadError;
        const {data}=sb.storage.from("player-avatars").getPublicUrl(path);
        const {error:saveError}=await sb.rpc("set_player_avatar",{g:game.id,p_url:data.publicUrl+"?v="+Date.now()});
        if(saveError)throw saveError;
      }
    }catch(error:any){
      alert((joined?"Entraste a la partida, pero no se pudo guardar tu foto: ":"No se pudo completar tu entrada: ")+(error?.message||"inténtalo de nuevo"));
    }finally{setUploadingSelfie(false);}
  };

  useEffect(()=>{
    if(c&&!me&&g&&localStorage.getItem("n")) {}
  },[c]);

  const isStealTurn=!!g&&g.phase==="steal"&&g.current_player===me?.id;
  const stealPlayer=g?.phase==="steal"
    ?p.find((x:any)=>x.id===g.current_player)
    :null;
  const stealTeam=g?.active_team?3-g.active_team:null;

  const on=!!g&&g.status==="playing"&&(
    (g.phase==="duel"&&g.duel_open&&captains.some((x:any)=>x.player_id===me?.id))||
    (g.phase==="play"&&g.current_player===me?.id)||
    (g.phase==="steal"&&isStealTurn)
  );

  const team=me?.team_idx?t[me.team_idx-1]?.name:null;

  // Toques del botón: se mandan en lotes para el premio "El más enfadoso".
  // "Rival" = toques mientras juega el otro equipo (o mientras roban puntos a tu equipo).
  const tapsPending=useRef({n:0,r:0});
  const gameIdRef=useRef<string|undefined>(undefined);
  gameIdRef.current=g?.id;
  const isRivalTurn=!!g&&g.status==="playing"&&!!me?.team_idx&&(
    (g.phase==="play"&&me.team_idx!==g.active_team)||
    (g.phase==="steal"&&me.team_idx===g.active_team)
  );
  const flushTaps=async()=>{
    const {n,r}=tapsPending.current;
    const gid=gameIdRef.current;
    if(!gid||!n)return;
    tapsPending.current={n:0,r:0};
    const {error}=await sb.rpc("add_taps",{g:gid,n,rival:r});
    if(error){
      tapsPending.current={n:tapsPending.current.n+n,r:tapsPending.current.r+r};
    }
  };
  const pressBuzzer=()=>{
    if(!g||!me)return;
    if(isRivalTurn){
      phoneTone("noise");
      tapsPending.current.n+=1;
      tapsPending.current.r+=1;
      if(navigator.vibrate)navigator.vibrate([45,35,85,35,130]);
      sb.rpc("make_noise",{g:g.id}).then(({error,data})=>{
        if(error)alert("No se pudo hacer ruido: "+error.message);
        else if(data!==true)console.info("La señal de ruido fue ignorada por las reglas de la partida o por el límite de frecuencia.");
      });
      setNoiseFeedback(true);
      window.setTimeout(()=>setNoiseFeedback(false),480);
      return;
    }
    if(g.status==="playing"){
      if(on)phoneTone("buzz");
      tapsPending.current.n+=1;
      if(navigator.vibrate)navigator.vibrate(on?30:10);
    }
    if(on)rpc("buzz",{g:g.id});
  };
  useEffect(()=>{
    const iv=setInterval(flushTaps,2000);
    return()=>clearInterval(iv);
  },[]);
  useEffect(()=>{
    if(g?.phase==="finished")flushTaps();
  },[g?.phase]);

  const message=!g?"Conectando con la partida…":
    g.status==="paused"?"La partida está en pausa":
    g.phase==="lobby"?"Esperando a que comience el concurso":
    g.phase==="finished"?"¡El concurso ha terminado!":
    g.phase==="steal"?(isStealTurn?"¡Tienes una única oportunidad para robar!":`Robo en curso: ${stealPlayer?.name||"el capitán rival"} tiene el turno`):
    on?"¡ES TU MOMENTO!":"Espera tu turno";

  return <>
    <style>{`
      .phone-app {
        min-height:100vh;
        box-sizing:border-box;
        padding:24px 17px;
        background:radial-gradient(circle at top,#214f7c,#101c38 60%,#080e20);
        color:white;
        font-family:Arial,sans-serif;
        display:flex;
        justify-content:center;
      }
      .phone-content {
        width:100%;
        max-width:480px;
        display:flex;
        flex-direction:column;
        gap:20px;
      }
      .phone-header {text-align:center;padding:12px 0}
      .phone-logo {
        color:#ffd447;
        font-size:clamp(2rem,9vw,3rem);
        font-weight:1000;
        line-height:1.1;
        text-shadow:0 4px #9b5410,0 0 20px #ffd44755;
        margin:0;
      }
      .phone-tagline {
        color:#b9d9ff;
        letter-spacing:4px;
        font-weight:bold;
        font-size:.75rem;
        margin-top:9px;
      }
      .phone-card {
        background:linear-gradient(145deg,#fff,#e8f1ff);
        color:#12294b;
        padding:22px;
        border-radius:22px;
        box-shadow:0 7px 0 #07152c;
      }
      .phone-card h2 {margin:0 0 15px;font-size:1.3rem}
      .phone-label {
        display:block;
        font-size:.8rem;
        font-weight:900;
        color:#365779;
        margin:13px 0 7px;
      }
      .phone-input {
        width:100%;
        box-sizing:border-box;
        border:2px solid #c7d8ec;
        background:white;
        color:#12294b;
        padding:15px;
        border-radius:12px;
        font-size:1.1rem;
        outline:none;
      }
      .phone-input:focus {border-color:#1677c8}
      .phone-join {
        width:100%;
        border:0;
        border-radius:13px;
        padding:17px;
        margin-top:18px;
        background:linear-gradient(135deg,#ffd94d,#f3a91c);
        color:#38240a;
        font-size:1.1rem;
        font-weight:1000;
        cursor:pointer;
        box-shadow:0 5px #b97812;
      }
      .phone-player {
        text-align:center;
        background:linear-gradient(135deg,#174d87,#102d58);
        border:2px solid #ffd447;
        border-radius:20px;
        padding:19px;
      }
      .phone-player small {color:#b9d9ff;font-weight:bold;letter-spacing:2px}
      .phone-player h2 {font-size:1.8rem;margin:8px 0;color:#ffd447}
      .phone-team {
        display:inline-block;
        background:#fff;
        color:#17416e;
        border-radius:30px;
        padding:8px 16px;
        font-weight:900;
        margin-top:5px;
      }
      .phone-scoreboard {
        display:grid;
        grid-template-columns:repeat(2,minmax(0,1fr));
        gap:10px;
      }
      .phone-score {
        background:#fff;
        color:#15365d;
        text-align:center;
        padding:14px 8px;
        border-radius:15px;
        border-bottom:5px solid #ffd447;
      }
      .phone-score strong {display:block;font-size:1rem}
      .phone-score span {display:block;font-size:2rem;font-weight:1000;color:#174d87}
      .phone-status {
        background:#173c65;
        border:1px solid #4779a9;
        padding:16px;
        text-align:center;
        border-radius:15px;
        font-weight:900;
        color:#d9eaff;
      }
      .phone-status.active {
        background:#174d38;
        border:2px solid #65e5a0;
        color:#baffd6;
      }
      .phone-buzzer {
        width:100%;
        min-height:190px;
        border:0;
        border-radius:28px;
        background:radial-gradient(circle at 35% 25%,#ff7777,#e31d38 65%,#9c1029);
        color:white;
        font-size:2.1rem;
        font-weight:1000;
        letter-spacing:1px;
        box-shadow:0 11px 0 #760e25,0 15px 28px #0006;
        cursor:pointer;
        transition:transform .12s,filter .12s;
      }
      .phone-buzzer:active:not(:disabled) {
        transform:translateY(8px);
        box-shadow:0 3px 0 #760e25;
      }
      .phone-buzzer{touch-action:manipulation;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}
      .phone-buzzer:disabled,.phone-buzzer.idle {
        background:linear-gradient(145deg,#53657b,#344459);
        color:#c5d1df;
        box-shadow:0 8px 0 #202d3d;
        opacity:.85;
      }
      .phone-buzzer.idle:active {
        transform:translateY(6px);
        box-shadow:0 2px 0 #202d3d;
      }
      .phone-buzzer.ready {
        animation:phone-pulse 1.3s infinite;
      }
      .phone-buzzer.noise-ready{
        background:linear-gradient(135deg,#ff8a3d,#e8508a 58%,#a92867);
        color:#fff;
        border:4px solid #ffe38b;
        box-shadow:0 9px 0 #79264f,0 0 25px #ff8a3d88;
        animation:phone-noise-ready .8s ease-in-out infinite alternate;
      }
      .phone-buzzer.noise-flash{filter:brightness(1.45);transform:scale(1.04) rotate(-1deg)}
      @keyframes phone-noise-ready{
        from{transform:scale(1);filter:saturate(1)}
        to{transform:scale(1.025);filter:saturate(1.5) brightness(1.12)}
      }
      @keyframes phone-pulse {
        0%,100% {filter:brightness(1);transform:scale(1)}
        50% {filter:brightness(1.2);transform:scale(1.025)}
      }
      .phone-footer {
        text-align:center;
        color:#9ebcdd;
        font-size:.75rem;
        letter-spacing:2px;
        padding:8px;
      }
      @media(max-width:380px) {
        .phone-app {padding:16px 12px}
        .phone-buzzer {min-height:165px;font-size:1.8rem}
      }
    `}</style>

    <div className="phone-app">
      <div className="phone-content">

        <header className="phone-header">
          <h1 className="phone-logo">🍍 100 PIÑAS DIJERON</h1>
          <div className="phone-tagline">¡EL GRAN CONCURSO!</div>
        </header>

        {!c||!me ? (
          <section className="phone-card">
            <h2>🎮 ¡Únete al concurso!</h2>
            <p>Ingresa el código de la sala y tu nombre para participar.</p>

            <label className="phone-label">CÓDIGO DE LA SALA</label>
            <input
              className="phone-input"
              placeholder="Ej. 492459"
              inputMode="numeric"
              value={k}
              onChange={e=>setK(e.target.value)}
            />

            <label className="phone-label">TU NOMBRE</label>
            <input
              className="phone-input"
              placeholder="¿Cómo te llamas?"
              value={n}
              onChange={e=>setN(e.target.value)}
              onKeyDown={e=>{if(e.key==="Enter")join()}}
            />

            <label className="phone-label">TU FOTO</label>
            {selfiePreview&&<img className="join-selfie-preview" src={selfiePreview} alt="Vista previa de tu selfie"/>}
            <label className="join-selfie-picker">
              📸 {selfieFile?"Cambiar foto":"Elegir foto de perfil"}
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{const file=e.target.files?.[0]||null;setSelfieFile(file);setSelfiePreview(file?URL.createObjectURL(file):"");}} style={{display:"none"}}/>
            </label>
            <small style={{display:"block",textAlign:"center",marginTop:8,color:"#6b7280"}}>Opcional · recorte automático · máximo 8 MB</small>

            <button className="phone-join" onClick={join} disabled={uploadingSelfie}>
              {uploadingSelfie?"⏳ PREPARANDO TU ENTRADA…":"¡ENTRAR AL JUEGO! 🍍"}
            </button>
          </section>
        ) : (
          <>
            <section className="phone-player">
              <small>¡BIENVENIDO AL CONCURSO!</small>
              <h2>{me.name}</h2>
              <label className="phone-avatar-edit">
                {uploadingSelfie?"⏳ Guardando foto…":me.avatar_url?"📸 Cambiar mi selfie":"📸 Subir mi selfie"}
                <input type="file" accept="image/*" capture="user" onChange={uploadSelfie} disabled={uploadingSelfie} style={{display:"none"}}/>
              </label>
              <small style={{display:"block",marginTop:8,letterSpacing:0}}>Recorte cuadrado automático · máximo 8 MB</small>
              <div className="phone-team">
                {team||"Esperando equipo…"}
              </div>
              <button
                className="phone-join"
                style={{marginTop:14}}
                onClick={enablePhoneSound}
              >
                {phoneSound?"🔊 SONIDO ACTIVADO":"🔇 ACTIVAR SONIDO"}
              </button>
            </section>

            <section className="phone-scoreboard">
              {t.map((x:any)=>(
                <div className="phone-score" key={x.idx}>
                  <strong>{x.name}</strong>
                  <span>{x.score}</span>
                  PUNTOS
                </div>
              ))}
            </section>

            <section style={{
              marginTop:14,
              padding:16,
              borderRadius:16,
              background:"linear-gradient(135deg,#fff4d6,#ffe3a3)",
              color:"#573b12",
              textAlign:"center",
              border:"2px solid #e8b84c"
            }}>
              <small style={{fontWeight:900,letterSpacing:2}}>PUNTOS DE ESTA RONDA</small>
              <div style={{fontSize:"2.5rem",fontWeight:1000,lineHeight:1.2}}>
                {g?.round_points ?? 0}
              </div>
              <small>Se sumarán al marcador al terminar la ronda</small>
            </section>

            {g?.phase==="steal" && (
              <section style={{
                marginTop:14,
                padding:20,
                borderRadius:16,
                background:"linear-gradient(135deg,#8b1724,#d52d3d)",
                color:"#fff",
                textAlign:"center",
                border:"3px solid #ffcf58",
                boxShadow:"0 0 22px #e83c4c88",
                animation:"phone-pulse 1s infinite"
              }}>
                <div style={{fontSize:"2.5rem"}}>🚨</div>
                <strong style={{fontSize:"1.5rem",display:"block"}}>
                  {isStealTurn?"¡TE TOCA ROBAR!":"¡ROBO EN CURSO!"}
                </strong>
                <p>
                  {isStealTurn
                    ? "Tienes una sola oportunidad. ¡Pulsa y responde para intentar llevarte los puntos!"
                    : `${stealPlayer?.name||"El capitán rival"} del ${t[(stealTeam||1)-1]?.name||"equipo contrario"} tiene la única oportunidad de robo.`}
                </p>
                <p style={{fontWeight:1000,fontSize:"1.1rem",marginBottom:0}}>
                  🏆 Hay {g.round_points||0} puntos en juego
                </p>
              </section>
            )}

            {g?.phase==="captain_vote"&&g.tv_screen==="vote"&&(
              <section className="phone-card">
                <h2>🗳️ Elige al capitán de tu equipo</h2>
                <p>Todos los integrantes de tu equipo deben votar. Solo puedes votar una vez.</p>
                {myTeamCaptain?
                  <div style={{padding:14,background:"#d9f6e5",borderRadius:12}}>
                    👑 Capitán elegido: <b>{p.find((x:any)=>x.id===myTeamCaptain.player_id)?.name}</b>
                  </div>
                  :myVote?
                    <div style={{padding:14,background:"#d9f6e5",borderRadius:12}}>
                      ✅ Tu voto quedó registrado. Espera a los demás integrantes.
                    </div>
                    :p.filter((x:any)=>x.team_idx===me?.team_idx).map((candidate:any)=>(
                      <button key={candidate.id} className="phone-join"
                        onClick={()=>rpc("vote_captain",{g:g.id,candidate:candidate.id})}>
                        👑 Votar por {candidate.name}
                      </button>
                    ))
                }
                <p>Votos de tu equipo: {votes.filter((x:any)=>x.team_idx===me?.team_idx).length}/{p.filter((x:any)=>x.team_idx===me?.team_idx).length}</p>
              </section>
            )}
            {g?.phase==="captain_vote"&&g.tv_screen==="captains"&&(
              <section className="phone-card" style={{textAlign:"center"}}>
                <h2>👑 ¡Capitanes elegidos!</h2>
                {captains.slice().sort((a:any,b:any)=>a.team_idx-b.team_idx).map((captain:any)=>{
                  const player=p.find((x:any)=>x.id===captain.player_id);
                  return <div key={captain.team_idx} style={{padding:12,margin:"10px 0",background:"#d9f6e5",borderRadius:14}}>
                    {player?.avatar_url?<img src={player.avatar_url} alt={"Foto de "+player.name} style={{width:92,height:92,objectFit:"cover",borderRadius:"50%",border:"4px solid #e8b84c"}}/>:<div style={{fontSize:48}}>🍍</div>}
                    <div style={{fontWeight:1000,fontSize:20}}>👑 {player?.name||"Capitán"}</div>
                    <div>{t[captain.team_idx-1]?.name||"Equipo "+captain.team_idx}</div>
                  </div>;
                })}
                <p>Espera a que el administrador muestre la primera pregunta.</p>
              </section>
            )}

            {g?.phase==="duel"&&(
              <section className="phone-card" style={{textAlign:"center"}}>
                <h2>⚔️ ¡Duelo de capitanes!</h2>
                {captains.map((x:any)=><p key={x.team_idx}>{t[x.team_idx-1]?.name}: <b>{p.find((y:any)=>y.id===x.player_id)?.name}</b></p>)}
                <p>{myCaptain?"Tú representas a tu equipo. ¡Prepárate para pulsar!":"Solo los capitanes pueden participar en el duelo."}</p>
              </section>
            )}

            {g?.phase==="play"&&(
              <section className="phone-card" style={{textAlign:"center"}}>
                <h2>🎯 Turno de juego</h2>
                <p>Jugador actual: <b>{p.find((x:any)=>x.id===g.current_player)?.name||"—"}</b></p>
                <p>El administrador calificará tu respuesta. El tiempo no aplica errores automáticamente.</p>
              </section>
            )}

            <div className={"phone-status"+(on?" active":"")}>
              {on?"🔥 ¡ES TU MOMENTO!":`⏳ ${message}`}
            </div>

            <button
              className={"phone-buzzer"+(on?" ready":isRivalTurn?" noise-ready":" idle")+(noiseFeedback?" noise-flash":"")}
              onClick={pressBuzzer}
            >
              {on?<>¡PULSA!<br/>🔴</>:
                isRivalTurn?<>📣 ¡HAZ RUIDO!<br/>🎉</>:
                g?.phase==="finished"?"🏆 FIN DEL JUEGO":
                g?.status==="paused"?"⏸ EN PAUSA":
                "ESPERA…"}
            </button>

            <section className="phone-reactions" aria-label="Reacciones de la audiencia">
              <small>¡ANIMA EL CONCURSO!</small>
              <div>{["👏","😂","😱","🔥","📣"].map((reaction:string)=>(
                <button key={reaction} className={reactionFeedback===reaction?"reaction-sent":""} onClick={()=>sendReaction(reaction)} aria-label={"Enviar reacción "+reaction}>{reaction}</button>))}</div>
              {reactionFeedback&&<small className="reaction-confirm">¡REACCIÓN ENVIADA! {reactionFeedback}</small>}
            </section>
            <div className="phone-footer">
              🍍 100 PIÑAS DIJERON · ¡MUCHA SUERTE!
            </div>
          </>
        )}
      </div>
    </div>
  </>;
}


export function Board(){
  const {g,t=[],p=[],r=[],b,c:captains=[],v:votes=[],e:events=[],tp:taps=[],d:duels=[],rx:reactions=[]}=useGame(qc());
  const tvScreen=g?.tv_screen||(g?.status==="lobby"?"waiting":g?.phase==="captain_vote"?"vote":"game");
  const [soundOn,setSoundOn]=useState(false);
  const [noiseFlash,setNoiseFlash]=useState(false);
  const crowdRef=useRef<number|null>(null);
  const noiseRef=useRef<number|null>(null);
  const [clock,setClock]=useState(Date.now());
  useEffect(()=>{
    const timer=setInterval(()=>setClock(Date.now()),250);
    return ()=>clearInterval(timer);
  },[]);
  const audioRef=useRef<ReturnType<typeof createGameAudio>|null>(null);
  const previousRef=useRef<any>(null);
  const soundPulseRef=useRef<number|null>(null);
  const timerSoundRef=useRef<{turn:string|null;second:number|null}>({turn:null,second:null});
  const [soundVolume,setSoundVolume]=useState(.72);

  const playerUrl=g
    ?`${location.origin}${import.meta.env.BASE_URL}play?c=${g.code}`
    :"";

  const playPattern=(kind:string)=>{if(soundOn)audioRef.current?.play(kind);};

  useEffect(()=>{
    audioRef.current?.setVolume(soundOn?soundVolume:0);
  },[soundVolume,soundOn]);

  const enableSound=async()=>{
    try{
      if(!audioRef.current)audioRef.current=createGameAudio();
      audioRef.current.setVolume(soundVolume);
      await audioRef.current.enable();
      setSoundOn(true);
      audioRef.current.play("start");
    }catch(e){
      alert("No se pudo activar el sonido en este navegador.");
    }
  };

  useEffect(()=>{
    const pulse=Number(g?.crowd_pulse||0);
    if(crowdRef.current===null){crowdRef.current=pulse;return;}
    if(pulse===crowdRef.current)return;
    crowdRef.current=pulse;
    const reactionSounds:any={"👏":"applause","😂":"laugh","😱":"suspense","🔥":"fanfare","📣":"noise"};
    if(soundOn)playPattern(reactionSounds[g?.crowd_kind]||"noise");
  },[g?.crowd_pulse,g?.crowd_kind,soundOn]);

  useEffect(()=>{
    const pulse=Number(g?.noise_pulse||0);
    if(noiseRef.current===null){noiseRef.current=pulse;return;}
    if(pulse===noiseRef.current)return;
    noiseRef.current=pulse;
    setNoiseFlash(true);
    if(soundOn)playPattern("noise");
    const timer=window.setTimeout(()=>setNoiseFlash(false),1900);
    return ()=>window.clearTimeout(timer);
  },[g?.noise_pulse,soundOn]);

  useEffect(()=>{
    if(!g)return;

    const current={
      round:g.round_no,
      revealed:r.length,
      strikes:g.strikes,
      phase:g.phase,
      buzz:b?.player_id,
      buzzRound:b?.round_no,
      duelOpen:g.duel_open,
      winner:g.winner_team,
      player:g.current_player,
      status:g.status,
      screen:g.tv_screen
    };

    const previous=previousRef.current;

    if(!previous){
      previousRef.current=current;
      return;
    }

    if(soundOn){
      if(previous.status!=="playing"&&current.status==="playing")playPattern("teamIntro");
      if(current.screen!==previous.screen&&current.screen==="question")playPattern("suspense");
      if(current.round!==previous.round){
        playPattern("start");
      }

      if(current.buzz&&
         current.buzz!==previous.buzz&&
         current.buzzRound===current.round&&
         current.phase==="duel"&&
         !current.duelOpen){
        playPattern("buzz");
      }

      if(current.revealed>previous.revealed){
        playPattern("answer");
      }

      if(current.strikes>previous.strikes){
        playPattern("strike");
      }

      if(current.phase!==previous.phase){
        if(current.phase==="captain_vote")playPattern("captainIntro");
        if(current.phase==="duel")playPattern("duelIntro");
        if(current.phase==="steal")playPattern("steal");
        if(current.phase==="round_end")playPattern("roundEnd");
        if(current.phase==="finished")playPattern("victory");
        if(current.phase==="play"&&previous.phase==="duel")playPattern("start");
      }
    }

    previousRef.current=current;
  },[
    g?.round_no,
    g?.phase,
    g?.strikes,
    g?.duel_open,
    g?.winner_team,
    g?.status,
    g?.tv_screen,
    r.length,
    b?.player_id,
    b?.round_no,
    g?.current_player,
    soundOn
  ]);

  useEffect(()=>{
    const pulse=Number(g?.sound_pulse||0);
    if(soundPulseRef.current===null){soundPulseRef.current=pulse;return;}
    if(pulse===soundPulseRef.current)return;
    soundPulseRef.current=pulse;
    if(soundOn)playPattern(String(g?.sound_kind||"start"));
  },[g?.sound_pulse,g?.sound_kind,soundOn]);

  useEffect(()=>{
    if(!g?.turn_started_at||g.phase!=="play") {
      timerSoundRef.current={turn:null,second:null};
      return;
    }
    const turn=String(g.current_player||g.turn_started_at);
    const remaining=Math.max(0,(g.round_seconds||25)-Math.floor((clock-new Date(g.turn_started_at).getTime())/1000));
    if(timerSoundRef.current.turn!==turn)timerSoundRef.current={turn,second:null};
    if(remaining<=5&&remaining>0&&remaining!==timerSoundRef.current.second){
      timerSoundRef.current.second=remaining;
      if(soundOn)playPattern("timer");
    }else if(remaining===0&&timerSoundRef.current.second!==0){
      timerSoundRef.current.second=0;
      if(soundOn)playPattern("timeup");
    }
  },[clock,g?.turn_started_at,g?.current_player,g?.phase,g?.round_seconds,soundOn]);

  const [showFinal,setShowFinal]=useState(false);
  const finalStarted=useRef(false);
  useEffect(()=>{
    if(g?.phase!=="finished"){finalStarted.current=false;return;}
    if(finalStarted.current)return;
    finalStarted.current=true;
    const timer=setTimeout(()=>setShowFinal(true),4000);
    return()=>clearTimeout(timer);
  },[g?.phase]);

  if(!g)return(
    <div className="tv-screen">
      <h1>🍍 100 PIÑAS DIJERON</h1>
      <h2>Esperando partida...</h2>
    </div>
  );

  const slots=Array.from(
    {length:Math.max(g.slot_count,5)},
    (_,i)=>r.find((x:any)=>x.rank===i+1)||{n:i+1}
  );

  const duelPlayer=p.find((x:any)=>x.id===b?.player_id);
  const duelTeam=t.find((x:any)=>x.idx===duelPlayer?.team_idx);

  const showDuelWinner=
    g.phase==="duel"&&
    !g.duel_open&&
    b?.round_no===g.round_no&&
    !!duelPlayer;

  return <div className={"tv-screen"+(noiseFlash?" noise-flash":"")}>
    <style>{`
      .tv-screen{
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
      .tv-screen *{box-sizing:border-box}

      /* Rediseño de transmisión: escenario limpio, compacto y legible a distancia. */
      .tv-screen{padding:clamp(12px,2vw,28px);gap:clamp(10px,1.4vw,18px);background:radial-gradient(ellipse at 50% -15%,#376b4b 0%,#1d4938 48%,#102d25 100%);color:#fff8e8;overflow-x:hidden}
      .tv-reaction-feed{position:fixed;right:clamp(10px,1.8vw,24px);bottom:clamp(10px,1.8vw,24px);z-index:30;display:flex;flex-direction:column;align-items:flex-end;gap:7px;max-width:min(300px,42vw);pointer-events:none}
      .tv-reaction-chip{display:flex;align-items:center;gap:9px;min-width:125px;max-width:100%;padding:7px 12px;border:1px solid #f4d477;border-radius:999px;background:#fff8e8;color:#174332;box-shadow:0 3px 0 #b88b3d,0 5px 14px #071d1666;animation:tvReactionIn .28s ease-out both}
      .tv-reaction-emoji{font-size:1.35rem;line-height:1}
      .tv-reaction-name{font-size:clamp(.72rem,1vw,.9rem);font-weight:900;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      @keyframes tvReactionIn{from{opacity:0;transform:translateX(18px) scale(.96)}to{opacity:1;transform:translateX(0) scale(1)}}
      @media(max-width:600px){.tv-reaction-feed{max-width:55vw}.tv-reaction-chip{min-width:0;padding:6px 9px}}
      .tv-screen>header{width:100%;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:10px clamp(12px,2vw,24px);border:1px solid #f4d47788;border-radius:16px;background:linear-gradient(100deg,#174332ee,#23543fee);box-shadow:0 5px 0 #0a251d,0 12px 30px #071d1666}
      .tv-title{font-size:clamp(1.35rem,2.5vw,2.5rem);line-height:1.05;color:#ffe28a;text-shadow:0 2px #8c5a1d;text-align:left}
      .tv-subtitle{display:none}
      .tv-sound{padding:9px 14px;border-radius:999px;border-color:#f6d56c;background:#f7e8c7;color:#174332;font-size:12px;white-space:nowrap}
      .tv-sound.enabled{background:#f5d36d;color:#173d2d}
      .tv-screen>header label{display:none!important}
      .tv-layout{width:100%;max-width:1600px;margin:0 auto;grid-template-columns:minmax(0,1fr)!important;gap:14px}
      .tv-main{width:100%;gap:clamp(10px,1.5vw,18px);padding:clamp(10px,1.8vw,22px);border:1px solid #f4d47766;border-radius:20px;background:linear-gradient(145deg,#f8edda 0%,#f0dfbd 100%);color:#174332;box-shadow:0 8px 0 #0a251d,0 16px 35px #061c1555}
      .tv-phase{color:#a64d68;font-size:clamp(.9rem,1.5vw,1.35rem);letter-spacing:2px;text-transform:uppercase}
      .tv-question{padding:clamp(14px,2vw,25px);border:3px solid #e4b94e;border-radius:16px;background:linear-gradient(135deg,#1c563e,#123b2d);color:#fff4d9;font-size:clamp(1.2rem,2.5vw,2.4rem);line-height:1.18;box-shadow:0 5px 0 #9b742e}
      .tv-round-question{width:100%;box-sizing:border-box;padding:clamp(22px,4vw,48px);border:4px solid #e4b94e;border-radius:24px;background:linear-gradient(145deg,#1c563e,#123b2d);color:#fff4d9;text-align:center;box-shadow:0 8px 0 #9b742e,0 18px 42px #071d1670}
      .tv-round-question .round-kicker{color:#ffdc70;font-size:clamp(1rem,2vw,1.5rem);font-weight:1000;letter-spacing:3px;text-transform:uppercase}
      .tv-round-question h2{margin:18px 0;font-size:clamp(1.8rem,4.5vw,4rem);line-height:1.15;color:#fff4d9;text-shadow:0 3px #0a2b20}
      .tv-round-question p{margin:0;color:#ffe08a;font-size:clamp(1rem,2vw,1.5rem);font-weight:900}
      .tv-duel-winner{padding:clamp(14px,2vw,24px);border:3px solid #e6bd55;border-radius:18px;background:linear-gradient(135deg,#fff0bd,#f5d77d);color:#214333;box-shadow:0 6px 0 #b78b37,0 12px 28px #72501e22}
      .tv-duel-winner h2{color:#9d4564}.tv-duel-winner p{color:#214333}.tv-duel-winner .duel-name{color:#174332}
      .tv-answers{gap:clamp(8px,1vw,14px)}
      .tv-answer{min-height:clamp(48px,7vh,76px);padding:10px 16px;border:2px solid #d5ad48;border-radius:12px;background:linear-gradient(110deg,#246344,#174b36);color:#fff5df;box-shadow:0 4px 0 #a27a2f;font-size:clamp(.95rem,1.65vw,1.55rem)}
      .tv-answer.hidden{border-color:#d9b653;background:linear-gradient(110deg,#24583e,#174330);color:#ffe28a}
      .tv-points{color:#ffe28a}.tv-strikes{min-height:clamp(28px,4vh,44px);color:#c23e59;text-shadow:none}
      .tv-scoreboard{grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:2px}
      .tv-team{padding:clamp(9px,1.3vw,15px);border:2px solid #d7b45a;border-radius:13px;border-bottom:4px solid #d7b45a;background:#fff8e8;color:#214333;box-shadow:0 3px 0 #c5a24b}
      .tv-team:nth-child(1){background:linear-gradient(145deg,#fff1bd,#f3d77f)}
      .tv-team:nth-child(2){background:linear-gradient(145deg,#ffe1e7,#efb6c4);border-color:#d77c9a}
      .tv-team-name{font-size:clamp(.8rem,1.25vw,1.15rem);color:#214333}
      .tv-score{font-size:clamp(1.65rem,3vw,2.8rem);color:#174332}
      .tv-footer{color:#f8e9c7;font-size:clamp(.65rem,.9vw,.8rem);letter-spacing:1.5px;opacity:.85}
      .tv-is-rules .tv-layout{display:none!important}
      .tv-is-playing .tv-participants{display:none!important}.tv-is-playing .tv-layout{grid-template-columns:minmax(0,1fr)!important}.tv-is-playing .tv-qr{display:none!important}
      .tv-is-lobby .tv-qr{background:#fff4dc;border:4px solid #e8c45d;box-shadow:0 8px 0 #0a251d,0 0 30px #f5d36d44}
      .tv-is-lobby .tv-qr h3,.tv-is-lobby .tv-code{color:#174332}.tv-is-lobby .tv-qr p{color:#31533e}
      .tv-participant-team,.tv-waiting-room{background:#174b36;border-color:#e5bf58}
      @media(max-width:760px){.tv-screen{padding:10px}.tv-screen>header{justify-content:center}.tv-title{text-align:center}.tv-scoreboard{grid-template-columns:1fr 1fr}.tv-scoreboard .tv-team:last-child{grid-column:1/-1}}

      .tv-turn-avatar{width:clamp(110px,17vw,190px);height:clamp(110px,17vw,190px);object-fit:cover;border-radius:50%;border:7px solid #ffd447;box-shadow:0 0 0 8px #e8508a,0 0 40px #ffd44788;margin:8px auto 18px;display:block;background:white}
      .tv-turn-avatar-placeholder{width:clamp(110px,17vw,190px);height:clamp(110px,17vw,190px);border-radius:50%;border:7px solid #ffd447;box-shadow:0 0 0 8px #e8508a;margin:8px auto 18px;display:grid;place-items:center;font-size:clamp(4rem,8vw,7rem);background:#fff}
      .tv-participant-photo{width:38px;height:38px;border-radius:50%;object-fit:cover;border:2px solid #ffd447;background:#fff;flex-shrink:0}
      .tv-answer:not(.hidden){animation:tvAnswerReveal .62s cubic-bezier(.18,.9,.3,1.25) both}
      @keyframes tvAnswerReveal{0%{opacity:.25;transform:perspective(600px) rotateX(65deg) scale(.86)}70%{opacity:1;transform:perspective(600px) rotateX(-7deg) scale(1.035)}100%{transform:perspective(600px) rotateX(0) scale(1)}}
      .tv-participant-team{animation:tvTeamEnter .65s cubic-bezier(.2,.9,.3,1.2) both}
      .tv-participant-team:nth-child(2){animation-delay:.18s}
      @keyframes tvTeamEnter{from{opacity:0;transform:translateY(22px) scale(.96)}to{opacity:1;transform:translateY(0) scale(1)}}
      .tv-screen.noise-flash{animation:tvCrowdShake 1.9s cubic-bezier(.36,.07,.19,.97);filter:saturate(1.55) contrast(1.08)}
      .tv-noise-overlay{position:fixed;inset:0;z-index:100;display:grid;place-items:center;padding:5vw;background:#101b2ddd;backdrop-filter:blur(5px);pointer-events:none;animation:tvNoiseOverlay 1.9s ease-out both}
      .tv-noise-banner{width:min(920px,96vw);padding:clamp(22px,5vw,58px) 24px;border:8px solid #fff0a6;border-radius:30px;background:repeating-linear-gradient(135deg,#a92345 0 24px,#d83c50 24px 48px);color:#fff8df;box-shadow:0 0 0 8px #173d2d,0 0 70px #ffca4b;transform:rotate(-2deg);text-align:center;font-size:clamp(2.1rem,7vw,6.5rem);font-weight:1000;line-height:1;text-shadow:0 5px #7d1833,0 0 22px #fff6}
      .tv-noise-banner small{display:block;margin-top:18px;font-size:clamp(.9rem,2.5vw,1.8rem);letter-spacing:2px}
      @keyframes tvNoiseOverlay{0%{opacity:0}8%,78%{opacity:1}100%{opacity:0}}
      @keyframes tvCrowdShake{
        0%,100%{transform:translate(0,0) rotate(0) scale(1)}
        5%,25%,45%,65%,85%{transform:translate(-13px,4px) rotate(-.55deg) scale(1.012)}
        15%,35%,55%,75%,95%{transform:translate(13px,-4px) rotate(.55deg) scale(1.012)}
      }
      .tv-title{
        margin:0;
        font-size:clamp(2rem,4vw,4rem);
        color:#ffd447;
        font-weight:1000;
        text-shadow:0 4px #9b5410,0 0 25px #ffd44770;
      }
      .tv-subtitle{
        color:#b9d9ff;
        letter-spacing:6px;
        font-weight:bold;
      }
      .tv-layout{
        display:grid;
        grid-template-columns:minmax(0,1fr) 230px;
        gap:20px;
        flex:1;
      }
      .tv-main{
        display:flex;
        flex-direction:column;
        gap:16px;
        min-width:0;
      }
      .tv-phase{
        color:#ffd447;
        font-size:clamp(1.1rem,2vw,1.7rem);
        font-weight:900;
      }
      .tv-question{
        background:linear-gradient(135deg,#19538c,#102d58);
        border:3px solid #ffd447;
        border-radius:18px;
        padding:22px;
        font-size:clamp(1.4rem,3vw,2.8rem);
        font-weight:900;
        box-shadow:0 7px #08172e;
      }
      .tv-duel-winner{
        background:linear-gradient(135deg,#ffe98b,#f5b82e);
        color:#102448;
        border:4px solid white;
        border-radius:22px;
        padding:25px;
        box-shadow:0 0 35px #ffd44790;
        animation:duelPop .65s ease-out,duelGlow 1.5s infinite alternate;
      }
      .tv-duel-winner h2{
        margin:0;
        font-size:clamp(1.5rem,4vw,3rem);
        font-weight:1000;
      }
      .tv-duel-winner .duel-name{
        margin:12px 0 5px;
        font-size:clamp(2rem,5vw,4rem);
        font-weight:1000;
      }
      .tv-duel-winner p{
        margin:7px 0;
        font-size:clamp(1.1rem,2vw,1.8rem);
        font-weight:900;
      }
      @keyframes duelPop{
        0%{transform:scale(.5);opacity:0}
        70%{transform:scale(1.08)}
        100%{transform:scale(1);opacity:1}
      }
      @keyframes duelGlow{
        from{box-shadow:0 0 15px #ffd44770}
        to{box-shadow:0 0 40px #ffd447}
      }
      .tv-answers{
        display:grid;
        grid-template-columns:1fr 1fr;
        gap:12px;
        flex:1;
        align-content:center;
      }
      .tv-answer{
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
        animation:answerIn .35s ease-out;
      }
      .tv-answer.hidden{
        color:#ffd447;
        background:#12345e;
      }
      .tv-points{
        color:#ffd447;
        font-size:1.3em;
      }
      @keyframes answerIn{
        from{transform:scale(.85);opacity:0}
        to{transform:scale(1);opacity:1}
      }
      .tv-strikes{
        color:#ff4653;
        font-size:clamp(2rem,4vw,3.5rem);
        font-weight:1000;
        letter-spacing:12px;
        min-height:45px;
        text-shadow:0 0 15px #ff465380;
      }
      .tv-scoreboard{
        display:grid;
        grid-template-columns:repeat(3,minmax(0,1fr));
        gap:12px;
      }
      .tv-team{
        padding:12px;
        background:linear-gradient(145deg,#fff,#dceaff);
        color:#102448;
        border-radius:14px;
        border-bottom:6px solid #ffd447;
      }
      .tv-team-name{
        font-size:clamp(.85rem,1.5vw,1.3rem);
        font-weight:900;
      }
      .tv-score{
        color:#123d75;
        font-size:clamp(2rem,4vw,3.5rem);
        font-weight:1000;
      }
      .tv-qr{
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
      .tv-qr h3{
        margin:0;
        color:#123d75;
        font-size:1.2rem;
      }
      .tv-code{
        font-size:1.8rem;
        font-weight:1000;
        letter-spacing:4px;
        color:#123d75;
        margin:0;
      }
      .tv-qr p{margin:0;font-weight:bold}
      .tv-sound{
        border:2px solid #ffd447;
        border-radius:30px;
        padding:10px 18px;
        background:#173d68;
        color:#fff;
        font-weight:900;
        font-size:14px;
        cursor:pointer;
      }
      .tv-sound.enabled{
        background:#216b4c;
        border-color:#75e4a7;
      }

      .tv-is-lobby .tv-layout{
        display:grid;
        grid-template-columns:1fr;
        justify-items:center;
      }
      .tv-is-lobby .tv-main,
      .tv-is-lobby .tv-participants,
      .tv-is-lobby .tv-footer{
        display:none;
      }
      .tv-is-lobby .tv-qr{
        width:min(100%,430px);
        min-height:330px;
        margin:0 auto;
        padding:25px;
        border-width:4px;
        box-shadow:0 12px 0 #08172e,0 0 35px #ffd44765;
        animation:tvQrFloat 3s ease-in-out infinite;
      }
      .tv-is-lobby .tv-qr svg{
        width:min(230px,65vw);
        height:auto;
      }
      .tv-is-starting .tv-layout,
      .tv-is-starting .tv-participants{
        display:none;
      }
      .tv-is-rules .tv-layout,
      .tv-is-rules .tv-participants,
      .tv-is-rules .tv-waiting-room,
      .tv-is-rules .tv-footer{display:none!important}
      .tv-captain-reveal{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:clamp(16px,3vw,36px);max-width:1100px;width:100%;margin:20px auto}
      .tv-captain-card{background:linear-gradient(145deg,#fff6dc,#ffe3a3);color:#174d2b;border:5px solid #f7c928;border-radius:28px;padding:clamp(18px,3vw,34px);box-shadow:0 10px 0 #7a4b18,0 0 35px #f7c92855;animation:duelPop .7s cubic-bezier(.2,1.3,.4,1) both}
      .tv-captain-card img,.tv-captain-photo-placeholder{width:clamp(130px,20vw,230px);height:clamp(130px,20vw,230px);object-fit:cover;border-radius:50%;border:8px solid #e8508a;box-shadow:0 0 0 5px #f7c928;background:white;display:grid;place-items:center;margin:0 auto 18px}
      .tv-captain-photo-placeholder{font-size:clamp(4rem,9vw,7rem)}
      .tv-captain-card h2{font-size:clamp(1.5rem,3.4vw,3rem);margin:8px 0}
      .tv-captain-card p{font-size:clamp(1rem,2vw,1.5rem);font-weight:900;margin:6px 0}
      @media(max-width:650px){.tv-captain-reveal{grid-template-columns:1fr}}
      .tv-is-playing .tv-participants,
      .tv-is-playing .tv-qr{
        display:none;
      }
      /* El QR se oculta durante la partida: la zona principal debe ocupar todo el ancho. */
      .tv-is-playing .tv-layout{grid-template-columns:minmax(0,1fr);}
      .tv-start-banner{
        max-width:1100px;
        margin:20px auto;
        padding:clamp(22px,4vw,42px);
        border:3px solid #ffd447;
        border-radius:25px;
        color:#102448;
        background:linear-gradient(120deg,#ffe98b,#ffc32f,#fff0ad);
        box-shadow:0 9px 0 #9b6417,0 0 40px #ffd44765;
        animation:tvStartPop .9s cubic-bezier(.2,.8,.2,1) both;
      }
      .tv-start-pineapple{font-size:clamp(2.5rem,5vw,4rem)}
      .tv-start-kicker{font-weight:1000;letter-spacing:4px}
      .tv-start-banner h2{
        margin:10px 0;
        font-size:clamp(1.8rem,4vw,3.8rem);
        font-weight:1000;
      }
      .tv-start-banner p{font-size:1.3rem;font-weight:900}
      @keyframes tvQrFloat{
        0%,100%{transform:translateY(0)}
        50%{transform:translateY(-9px)}
      }
      @keyframes tvStartPop{
        0%{opacity:0;transform:scale(.55) rotate(-3deg)}
        70%{opacity:1;transform:scale(1.04) rotate(1deg)}
        100%{opacity:1;transform:scale(1) rotate(0)}
      }
      .tv-footer{
        color:#a9c9ef;
        font-size:.85rem;
        letter-spacing:2px;
      }
      .tv-participants {
        display:grid;
        grid-template-columns:repeat(2,minmax(0,1fr));
        gap:14px;
        margin:18px 0;
      }
      .tv-participant-team {
        background:linear-gradient(145deg,#173c65,#102448);
        border:2px solid #4779a9;
        border-radius:15px;
        padding:14px;
      }
      .tv-participant-team h3 {
        margin:0 0 10px;
        color:#ffd447;
        font-size:1.05rem;
      }
      .tv-participant-list {
        display:flex;
        flex-wrap:wrap;
        gap:8px;
      }
      .tv-participant {
        display:flex;
        align-items:center;
        gap:7px;
        padding:9px 13px;
        border-radius:20px;
        background:#ffffff18;
        color:white;
        font-weight:800;
        animation:participantIn .65s cubic-bezier(.2,.8,.2,1) both;
      }
      .tv-participant-dot {
        width:10px;
        height:10px;
        border-radius:50%;
        background:#7b8794;
        flex-shrink:0;
      }
      .tv-participant-dot.online {
        background:#43e58b;
        box-shadow:0 0 9px #43e58b;
      }
      .tv-waiting-room {
        background:linear-gradient(145deg,#173c65,#102448);
        border:3px solid #ffd447;
        border-radius:18px;
        padding:20px;
        margin:18px 0;
        box-shadow:0 7px #08172e;
      }
      .tv-waiting-room h2 {
        color:#ffd447;
        text-align:center;
        margin:0 0 16px;
        font-size:clamp(1.1rem,2vw,1.7rem);
      }
      .tv-waiting-list {
        display:flex;
        justify-content:center;
        flex-wrap:wrap;
        gap:12px;
        min-height:45px;
      }
      .tv-waiting-list .tv-participant {
        background:linear-gradient(145deg,#28639a,#173d68);
        border:1px solid #65baff;
        font-size:clamp(1rem,1.7vw,1.3rem);
      }
      @keyframes participantIn {
        from {opacity:0;transform:translateY(24px) scale(.85)}
        to {opacity:1;transform:translateY(0) scale(1)}
      }
      @media(max-width:760px) {
        .tv-layout {grid-template-columns:1fr}
        .tv-answers {grid-template-columns:1fr}
        .tv-qr {flex-direction:row;flex-wrap:wrap}
        .tv-scoreboard {grid-template-columns:1fr 1fr}
      }
      @media(max-width:600px) {
        .tv-participants {grid-template-columns:1fr}
      }

    `}
      /* Modo de una sola vista para MacBook y pantallas HDMI: el tablero usa el alto visible. */
      @media (min-width:700px) and (max-height:1100px){
        .tv-screen{height:100vh;height:100svh;min-height:0;overflow:hidden;padding:clamp(7px,1vh,14px);gap:clamp(5px,0.8vh,10px)}
        .tv-screen>header{flex:0 0 auto;min-height:0;padding:6px 12px;gap:8px}
        .tv-screen>header .tv-title{font-size:clamp(1.25rem,2.1vw,2rem)}
        .tv-layout{flex:1 1 auto;min-height:0;overflow:hidden;gap:8px}
        .tv-main{min-height:0;overflow:hidden;gap:clamp(5px,.8vh,9px);padding:clamp(7px,.9vw,13px)}
        .tv-phase{font-size:clamp(.78rem,1.1vw,1.1rem);letter-spacing:1px}
        .tv-round-question{padding:clamp(10px,1.6vh,20px);border-width:3px;border-radius:17px}
        .tv-round-question .round-kicker{font-size:clamp(.8rem,1.4vw,1.2rem);letter-spacing:2px}
        .tv-round-question h2{font-size:clamp(1.45rem,3.1vw,3rem);line-height:1.08;margin:clamp(7px,1vh,13px) 0}
        .tv-round-question p{font-size:clamp(.85rem,1.25vw,1.15rem)}
        .tv-duel-winner{padding:clamp(10px,1.5vh,18px)}
        .tv-duel-winner h2{font-size:clamp(1.25rem,2.6vw,2.4rem)}
        .tv-duel-winner p{font-size:clamp(.9rem,1.4vw,1.25rem);margin:4px 0}
        .tv-turn-avatar,.tv-turn-avatar-placeholder{width:clamp(76px,12vh,125px);height:clamp(76px,12vh,125px);margin:4px auto 8px}
        .tv-answers{min-height:0;gap:clamp(5px,.7vh,8px);align-content:center}
        .tv-answer{height:clamp(38px,5.6vh,62px);min-height:0;padding:6px 10px;font-size:clamp(.82rem,1.25vw,1.2rem)}
        .tv-strikes{min-height:clamp(20px,2.8vh,32px);font-size:clamp(1.4rem,2.6vw,2.4rem);letter-spacing:7px}
        .tv-scoreboard{flex:0 0 auto;gap:7px}
        .tv-team{padding:clamp(6px,.8vh,10px)}
        .tv-team-name{font-size:clamp(.72rem,1vw,.98rem)}
        .tv-score{font-size:clamp(1.4rem,2.4vw,2.25rem)}
        .tv-team>div:last-child{font-size:.72rem}
        .tv-footer{flex:0 0 auto;font-size:.62rem;letter-spacing:1px}
        .tv-captain-reveal{margin:8px auto;gap:12px}
        .tv-captain-card{padding:12px;border-width:3px}
        .tv-captain-card img,.tv-captain-photo-placeholder{width:clamp(82px,13vh,145px);height:clamp(82px,13vh,145px);border-width:5px;margin-bottom:8px}
        .tv-captain-card h2{font-size:clamp(1.2rem,2.4vw,2.2rem)}
        .tv-captain-card p{font-size:clamp(.8rem,1.2vw,1.1rem)}
        .tv-start-banner{margin:0 auto;padding:clamp(10px,1.4vh,17px);border-radius:16px}
        .tv-start-pineapple{font-size:clamp(1.5rem,3vh,2.5rem)}
        .tv-start-banner h2{font-size:clamp(1.25rem,2.6vw,2.4rem);margin:5px 0}
        .tv-start-banner p{font-size:clamp(.85rem,1.2vw,1.1rem);margin:5px 0}
        .tv-start-banner>div[style*="display: grid"]{gap:7px!important;margin-top:8px!important}
        .tv-participants{gap:7px;margin:6px 0}
        .tv-participant-team{padding:7px}
        .tv-participant-team h3{font-size:.85rem;margin-bottom:5px}
        .tv-participant{padding:5px 8px;font-size:.78rem}
        .tv-participant-photo{width:25px;height:25px}
        .tv-waiting-room{padding:10px;margin:6px 0}
        .tv-waiting-room h2{margin-bottom:7px}
        .tv-waiting-list{gap:6px}
      }
      @media (min-width:700px) and (max-height:760px){
        .tv-screen{padding:5px;gap:4px}
        .tv-screen>header{padding:4px 8px}
        .tv-main{padding:6px;gap:4px}
        .tv-round-question{padding:8px}
        .tv-round-question h2{font-size:clamp(1.2rem,2.6vw,2.3rem);margin:5px 0}
        .tv-answer{height:36px;padding:4px 8px}
        .tv-team{padding:5px}
        .tv-score{font-size:1.35rem}
      }
</style>

    {showFinal&&<FinalShow g={g} t={t} p={p} e={events} tp={taps} d={duels}
      play={playPattern} onClose={()=>setShowFinal(false)}/>}
      {noiseFlash&&<div className="tv-noise-overlay" role="status" aria-live="assertive"><div className="tv-noise-banner">📣 ¡BASTA DE RUIDO!<small>¡EL PÚBLICO ESTÁ FUERA DE CONTROL!</small></div></div>}
      {!!(Array.isArray(reactions)&&reactions.length)&&<aside className="tv-reaction-feed" aria-label="Reacciones de los participantes">
        {reactions.slice(0,6).map((item:any)=>(
          <div className="tv-reaction-chip" key={item.id}>
            <span className="tv-reaction-emoji">{item.reaction}</span>
            <span className="tv-reaction-name">{item.player_name}</span>
          </div>
        ))}
      </aside>}
      <header>
        <h1 className="tv-title">🍍 100 PIÑAS DIJERON</h1>
        <div className="tv-subtitle">¡EL GRAN CONCURSO!</div>
        <button
          className={"tv-sound"+(soundOn?" enabled":"")}
          onClick={()=>{
            if(soundOn){setSoundOn(false);audioRef.current?.setVolume(0);}
            else enableSound();
          }}
        >
          {soundOn?"🔊 SILENCIAR":"🔇 ACTIVAR SONIDO"}
        </button>
        <label style={{display:"inline-flex",alignItems:"center",gap:8,marginLeft:10,fontWeight:800}}>
          🔉 <input aria-label="Volumen de TV" type="range" min="0" max="1" step=".05"
            value={soundVolume} onChange={e=>setSoundVolume(Number(e.target.value))}
            style={{width:110,accentColor:"#e8508a"}}/>
        </label>
        {g.phase==="finished"&&
          <button className="tv-sound enabled" style={{marginLeft:8}} onClick={()=>setShowFinal(true)}>
            🎬 VER VIDEO FINAL
          </button>}
        <FullscreenButton className="tv-sound enabled"/>
      </header>

      {g.status==="lobby"&&tvScreen!=="rules" ? (
        <section className="tv-waiting-room">
          <h2>👥 PARTICIPANTES EN SALA</h2>
          <div className="tv-waiting-list">
            {p.map((player:any)=>(
              <div className="tv-participant" key={player.id}>
                {player.avatar_url?<img className="tv-participant-photo" src={player.avatar_url} alt={"Foto de "+player.name}/>:<span className={"tv-participant-dot"+(player.connected?" online":"")}></span>}
                {player.name}
              </div>
            ))}
            {p.length===0 && <span>Esperando participantes...</span>}
          </div>
        </section>
      ) : (
        <div className="tv-participants">
          {t.map((team:any)=>(
            <section className="tv-participant-team" key={team.idx}>
              <h3>🏆 {team.name}</h3>
              <div className="tv-participant-list">
                {p.filter((player:any)=>player.team_idx===team.idx).map((player:any)=>(
                  <div className="tv-participant" key={player.id+"-"+player.team_idx}>
                    {player.avatar_url?<img className="tv-participant-photo" src={player.avatar_url} alt={"Foto de "+player.name}/>:<span className={"tv-participant-dot"+(player.connected?" online":"")}></span>}
                    {player.name}
                    {captains.some((x:any)=>x.player_id===player.id)&&" 👑"}
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
      {tvScreen==="rules"&&(
        <section className="tv-start-banner">
          <div className="tv-start-pineapple">🍍</div>
          <div className="tv-start-kicker">¡ATENCIÓN, CONCURSANTES!</div>
          <h2>{g.status==="lobby"?"¡BIENVENIDOS A 100 PIÑAS DIJERON!":"¡LA PARTIDA HA COMENZADO!"}</h2>
          <p>{g.status==="lobby"?"Conozcan las reglas antes de comenzar.":"¡Estas son las reglas para ganar!"}</p>
          <div style={{
            display:"grid",
            gridTemplateColumns:"repeat(auto-fit,minmax(210px,1fr))",
            gap:12,
            width:"100%",
            maxWidth:900,
            margin:"20px auto 0",
            textAlign:"left"
          }}>
            {[
              ["1","🗳️ ELIGAN A SU CAPITÁN","Solo se vota una vez, en la primera ronda. En las siguientes, los capitanes se sortean."],
              ["2","⚔️ DUELO DE CAPITANES","Los dos capitanes compiten por el derecho de jugar. ¡Hay que estar atentos al timbre!"],
              ["3","🎯 ADIVINEN","El equipo responde por turnos. Cada jugador tiene 25 segundos y el administrador valida las respuestas."],
              ["4","✖️ TRES ERRORES","Al acumular tres errores, el equipo contrario tendrá una oportunidad de robar."],
              ["5","🚨 ¡ROBO!","Solo el capitán del equipo contrario puede responder. Si acierta, se lleva los puntos de la ronda; si falla, los conserva el otro equipo."],
              ["6","🏆 ¡A GANAR!","Gana el primer equipo que llegue a 500 puntos."]
            ].map(([number,title,description])=>(
              <div key={number} style={{
                background:"#102b50",
                border:"2px solid #d4a936",
                borderRadius:14,
                padding:"13px 15px",
                color:"#fff"
              }}>
                <div style={{color:"#ffd447",fontSize:12,fontWeight:1000}}>REGLA {number}</div>
                <strong style={{display:"block",margin:"5px 0",color:"#ffd447"}}>{title}</strong>
                <span style={{fontSize:13,lineHeight:1.4}}>{description}</span>
              </div>
            ))}
          </div>
        </section>
      )}
      <div className="tv-layout" style={{display:tvScreen==="rules"?"none":undefined,gridTemplateColumns:"minmax(0,1fr)"}}> 
        <main className="tv-main">
          <div className="tv-phase">
            {tvScreen==="question"?"PREGUNTA":tvScreen==="vote"?"VOTACIÓN DE CAPITANES":tvScreen==="captains"?"REVELACIÓN DE CAPITANES":PH[g.phase]}
            {g.active_team&&` · ${t[g.active_team-1]?.name||""}`}
            {g.phase==="finished"&&(g.winner_team?` 🎉 ¡GANÓ ${t[g.winner_team-1]?.name||""}!`:" 🤝 ¡EMPATE!")}
          </div>


          {tvScreen==="question"&&g.question_text&&(
            <section className="tv-round-question" aria-live="polite">
              <div className="round-kicker">🍍 RONDA {g.round_no} · ¡NUEVA PREGUNTA!</div>
              <h2>{g.question_text}</h2>
              <p>⚔️ CAPITANES, ¡PREPÁRENSE PARA EL DUELO!</p>
            </section>
          )}

          {tvScreen==="vote"&&g.phase==="captain_vote"&&(
            <section className="tv-duel-winner">
              <h2>🗳️ VOTACIÓN DE CAPITANES</h2>
              {t.map((team:any)=>{
                const total=p.filter((x:any)=>x.team_idx===team.idx).length;
                const count=votes.filter((x:any)=>x.team_idx===team.idx).length;
                const captain=captains.find((x:any)=>x.team_idx===team.idx);
                return <p key={team.idx}>🏆 {team.name}: {captain
                  ?`👑 ${p.find((x:any)=>x.id===captain.player_id)?.name}`
                  :`${count} de ${total} votos`}
                </p>;
              })}
            </section>
          )}

          {tvScreen==="captains"&&g.phase==="captain_vote"&&(
            <section style={{width:"100%"}}>
              <h2 className="tv-title" style={{fontSize:"clamp(2rem,5vw,4rem)"}}>👑 ¡ESTOS SON SUS CAPITANES!</h2>
              <div className="tv-captain-reveal">
                {captains.slice().sort((a:any,b:any)=>a.team_idx-b.team_idx).map((captain:any)=>{
                  const player=p.find((x:any)=>x.id===captain.player_id);
                  return <article className="tv-captain-card" key={captain.team_idx}>
                    {player?.avatar_url?<img src={player.avatar_url} alt={"Foto de "+player.name}/>:<div className="tv-captain-photo-placeholder">🍍</div>}
                    <p>CAPITÁN DEL {t[captain.team_idx-1]?.name||"EQUIPO "+captain.team_idx}</p>
                    <h2>{player?.name||"Capitán"}</h2>
                    <p>👑 {captain.vote_count} votos {captain.tie_broken?"· desempate":""}</p>
                  </article>;
                })}
              </div>
              <p className="tv-subtitle">¡LA PRIMERA PREGUNTA ESTÁ POR COMENZAR!</p>
            </section>
          )}

          {tvScreen==="game"&&g.phase==="duel"&&(
            <section className="tv-duel-winner">
              <h2>⚔️ DUELO DE CAPITANES</h2>
              {captains.map((x:any)=><p key={x.team_idx}>🏆 {t[x.team_idx-1]?.name}: <b>{p.find((y:any)=>y.id===x.player_id)?.name}</b></p>)}
              {g.duel_open&&<p>¡Que pulsen los capitanes!</p>}
              {!g.duel_open&&b?.round_no===g.round_no&&<p>¡El administrador está decidiendo qué equipo juega!</p>}
            </section>
          )}

          {tvScreen==="game"&&["play","steal"].includes(g.phase)&&(
            <section className="tv-duel-winner">
              <h2>{g.phase==="steal"?"🚨 TURNO DE ROBO":"🎯 JUGADOR EN TURNO"}</h2>
              {p.find((x:any)=>x.id===g.current_player)?.avatar_url
                ?<img className="tv-turn-avatar" src={p.find((x:any)=>x.id===g.current_player)?.avatar_url} alt={"Foto de "+p.find((x:any)=>x.id===g.current_player)?.name}/>
                :<div className="tv-turn-avatar-placeholder">🍍</div>}
              <div className="duel-name">{p.find((x:any)=>x.id===g.current_player)?.name||"—"}</div>
              {g.turn_started_at&&g.phase==="play"&&(()=>{
                const remaining=Math.max(0,(g.round_seconds||25)-Math.floor((clock-new Date(g.turn_started_at).getTime())/1000));
                return <p style={{fontSize:30}}>⏱️ {remaining>0?remaining+" segundos":"¡TIEMPO TERMINADO!"}</p>;
              })()}
              {g.phase==="steal"&&<>
                <p style={{fontSize:22,fontWeight:1000,color:"#ffd447"}}>
                  🚨 ¡UNA SOLA OPORTUNIDAD DE ROBO!
                </p>
                <p style={{fontSize:19}}>
                  👑 {p.find((x:any)=>x.id===g.current_player)?.name||"Capitán"}
                </p>
                <p>
                  Representa a {t[(3-(g.active_team||1))-1]?.name||"el equipo contrario"}
                </p>
                <p>
                  🏆 {g.round_points||0} puntos en juego. Si falla, los puntos se quedan con {t[(g.active_team||1)-1]?.name||"el equipo original"}.
                </p>
              </>}
            </section>
          )}

          {tvScreen==="game"&&showDuelWinner&&(
            <div className="tv-duel-winner">
              <h2>🎉 ¡TENEMOS GANADOR!</h2>
              <div className="duel-name">
                {duelPlayer.name.toUpperCase()}
              </div>
              <p>🏆 {duelTeam?.name||"SU EQUIPO"}</p>
              <p>¡HA GANADO EL DUELO!</p>
            </div>
          )}

          {tvScreen==="game"&&!["lobby","question"].includes(g.phase)&&<>
            <div className="tv-answers">
              {slots.map((s:any,i:number)=>(
                <div
                  key={i}
                  className={"tv-answer "+(s.text?"":"hidden")}
                >
                  <span>
                    {s.text?s.text.toUpperCase():`RESPUESTA ${i+1}`}
                  </span>
                  <span className="tv-points">
                    {s.text?s.points:"?"}
                  </span>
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
              <div className="tv-team-name">⭐ RONDA · {g.round_multiplier||1}×</div>
              <div className="tv-score">{g.round_points}</div>
              <div>PUNTOS BASE</div>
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
  </div>;
}
