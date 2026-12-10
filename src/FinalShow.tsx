import { useEffect, useMemo, useState } from "react";
import { computeAwards, topPlayers } from "./awards";

type Props = {
  g: any;
  t: any[];
  p: any[];
  e: any[];
  tp: any[];
  d: any[];
  play: (kind: string) => void;
  onClose: () => void;
};

const COLORS = ["#f7c928", "#e8508a", "#1f7a3d", "#fff6dc", "#ff9f1c", "#2ec4b6"];

function Confetti({ count = 90 }: { count?: number }) {
  const pieces = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        left: Math.random() * 100,
        delay: Math.random() * 1.2,
        dur: 2.6 + Math.random() * 2.4,
        size: 8 + Math.random() * 10,
        color: COLORS[i % COLORS.length],
        rot: Math.random() * 360,
        round: Math.random() > 0.6
      })),
    [count]
  );
  return (
    <div className="fs-confetti" aria-hidden>
      {pieces.map((c, i) => (
        <span
          key={i}
          style={{
            left: c.left + "%",
            width: c.size,
            height: c.round ? c.size : c.size * 0.45,
            background: c.color,
            borderRadius: c.round ? "50%" : 2,
            animationDelay: c.delay + "s",
            animationDuration: c.dur + "s",
            transform: `rotate(${c.rot}deg)`
          }}
        />
      ))}
    </div>
  );
}

export default function FinalShow({ g, t, p, e, tp, d, play, onClose }: Props) {
  const teamName = (idx?: number) => (idx ? t[idx - 1]?.name || `Equipo ${idx}` : "");
  const awards = useMemo(() => computeAwards(p, e, tp, d), []); // se calcula una vez al empezar
  const podium = useMemo(() => topPlayers(p, e, 3), []);

  const s1 = t[0]?.score ?? 0;
  const s2 = t[1]?.score ?? 0;
  const winnerIdx: number | null = g.winner_team || (s1 > s2 ? 1 : s2 > s1 ? 2 : null);

  type Stage = { id: string; ms: number; sound?: string; confetti?: boolean; node: JSX.Element };
  const stages: Stage[] = useMemo(() => {
    const list: Stage[] = [];

    list.push({
      id: "intro",
      ms: 5000,
      sound: "drum",
      node: (
        <>
          <div className="fs-emoji fs-bounce">🍍</div>
          <h1 className="fs-big">¡SE ACABÓ EL JUEGO!</h1>
          <p className="fs-sub">Es hora de entregar los premios…</p>
        </>
      )
    });

    list.push({
      id: "score",
      ms: 6000,
      sound: "start",
      node: (
        <>
          <h2 className="fs-title">MARCADOR FINAL</h2>
          <div className="fs-score-row">
            {[0, 1].map(i => (
              <div key={i} className={"fs-score-card" + (winnerIdx === i + 1 ? " win" : "")}>
                <div className="fs-team">{t[i]?.name}</div>
                <div className="fs-score">{t[i]?.score ?? 0}</div>
                <div className="fs-pts">PUNTOS</div>
              </div>
            ))}
          </div>
        </>
      )
    });

    list.push({
      id: "winner",
      ms: 8000,
      sound: "victory",
      confetti: true,
      node: winnerIdx ? (
        <>
          <div className="fs-emoji fs-spin">🏆</div>
          <h2 className="fs-title">¡LOS GANADORES!</h2>
          <h1 className="fs-big gold">{teamName(winnerIdx)}</h1>
          <p className="fs-sub">{p.filter(x => x.team_idx === winnerIdx).map(x => x.name).join(" · ")}</p>
        </>
      ) : (
        <>
          <div className="fs-emoji fs-bounce">🤝</div>
          <h1 className="fs-big gold">¡EMPATE!</h1>
          <p className="fs-sub">Las dos piñas llegaron igual de lejos</p>
        </>
      )
    });

    awards.forEach(a => {
      list.push({
        id: a.id + "-s",
        ms: 3600,
        sound: "drum",
        node: (
          <>
            <p className="fs-sub">{a.blurb}</p>
            <div className="fs-emoji fs-shake">{a.emoji}</div>
            <h2 className="fs-title">{a.title}</h2>
            <div className="fs-dots">¿Quién será?</div>
          </>
        )
      });
      list.push({
        id: a.id + "-r",
        ms: 6500,
        sound: "fanfare",
        confetti: true,
        node: (
          <>
            <div className="fs-emoji fs-bounce">{a.emoji}</div>
            <h2 className="fs-title">{a.title}</h2>
            <div className="fs-winners">
              {a.winners.map(w => (
                <div key={w.id} className="fs-winner">
                  <div className="fs-winner-name">{w.name}</div>
                  <div className="fs-winner-team">{teamName(w.team_idx)}</div>
                </div>
              ))}
            </div>
            <p className="fs-stat">{a.stat}</p>
          </>
        )
      });
    });

    if (podium.length) {
      const order = [podium[1], podium[0], podium[2]]; // 2º, 1º, 3º
      const medals = ["🥈", "🥇", "🥉"];
      const heights = [150, 210, 110];
      list.push({
        id: "podium",
        ms: 8500,
        sound: "fanfare",
        confetti: true,
        node: (
          <>
            <h2 className="fs-title">PODIO DE JUGADORES</h2>
            <p className="fs-sub">Por puntos aportados</p>
            <div className="fs-podium">
              {order.map((x, i) =>
                x ? (
                  <div key={x.player.id} className="fs-pod">
                    <div className="fs-pod-name">{x.player.name}</div>
                    <div className="fs-pod-pts">{x.points} pts</div>
                    <div className="fs-pod-block" style={{ height: heights[i], animationDelay: i * 0.25 + "s" }}>
                      {medals[i]}
                    </div>
                  </div>
                ) : (
                  <div key={i} className="fs-pod" />
                )
              )}
            </div>
          </>
        )
      });
    }

    list.push({
      id: "credits",
      ms: 14000,
      node: (
        <>
          <h2 className="fs-title">GRACIAS POR JUGAR</h2>
          <div className="fs-credits-window">
            <div className="fs-credits-scroll">
              {[1, 2].map(idx => (
                <div key={idx}>
                  <div className="fs-credits-team">{teamName(idx)}</div>
                  {p.filter(x => x.team_idx === idx).map(x => (
                    <div key={x.id} className="fs-credits-name">{x.name}</div>
                  ))}
                </div>
              ))}
              <div className="fs-credits-team">🍍 100 PIÑAS DIJERON 🍍</div>
            </div>
          </div>
        </>
      )
    });

    list.push({
      id: "end",
      ms: 0,
      node: (
        <>
          <div className="fs-emoji fs-bounce">🍍</div>
          <h1 className="fs-big gold">¡HASTA LA PRÓXIMA!</h1>
        </>
      )
    });

    return list;
  }, []);

  const [i, setI] = useState(0);
  const stage = stages[Math.min(i, stages.length - 1)];

  useEffect(() => {
    if (stage.sound) play(stage.sound);
    if (!stage.ms) return;
    const timer = setTimeout(() => setI(x => Math.min(x + 1, stages.length - 1)), stage.ms);
    return () => clearTimeout(timer);
  }, [i]);

  return (
    <div className="fs-root">
      <style>{`
        .fs-root{position:fixed;inset:0;z-index:1000;overflow:hidden;color:#fff6dc;text-align:center;
          display:flex;align-items:center;justify-content:center;font-family:system-ui,Arial,sans-serif;
          background:radial-gradient(ellipse at center,#2a9d57 0%,#13552a 55%,#082c15 100%)}
        .fs-root *{box-sizing:border-box}
        .fs-stage{width:100%;max-width:1200px;padding:3vh 4vw;animation:fsIn .6s ease both}
        .fs-emoji{font-size:clamp(4rem,16vh,10rem);line-height:1;margin-bottom:1vh}
        .fs-big{font-size:clamp(2.2rem,9vw,6.5rem);font-weight:1000;margin:.2em 0;letter-spacing:2px;
          text-shadow:0 6px 0 #0006}
        .fs-big.gold{color:#f7c928}
        .fs-title{font-size:clamp(1.6rem,5.5vw,3.8rem);font-weight:1000;color:#f7c928;margin:.2em 0;letter-spacing:2px}
        .fs-sub{font-size:clamp(1.1rem,2.8vw,2rem);opacity:.92;margin:.4em 0}
        .fs-dots{font-size:clamp(1.4rem,4vw,2.6rem);font-weight:800;margin-top:2vh;animation:fsBlink .9s infinite}
        .fs-winners{display:flex;gap:2vw;justify-content:center;flex-wrap:wrap;margin:2vh 0}
        .fs-winner{background:#fff6dc;color:#13552a;border:6px solid #f7c928;border-radius:26px;
          padding:2vh 3vw;animation:fsPop .7s cubic-bezier(.2,1.6,.4,1) both;box-shadow:0 10px 0 #0005}
        .fs-winner-name{font-size:clamp(2rem,7vw,5rem);font-weight:1000}
        .fs-winner-team{font-size:clamp(1rem,2.4vw,1.7rem);color:#e8508a;font-weight:800}
        .fs-stat{font-size:clamp(1.3rem,3.6vw,2.6rem);font-weight:800;color:#f7c928}
        .fs-score-row{display:flex;gap:3vw;justify-content:center;flex-wrap:wrap;margin-top:3vh}
        .fs-score-card{background:#0d4d25;border:5px solid #f7c92866;border-radius:26px;padding:3vh 4vw;min-width:30vw;
          animation:fsPop .7s both}
        .fs-score-card.win{border-color:#f7c928;background:#145a2d;box-shadow:0 0 50px #f7c92877}
        .fs-team{font-size:clamp(1.3rem,3.5vw,2.4rem);font-weight:800}
        .fs-score{font-size:clamp(3.5rem,13vw,9rem);font-weight:1000;color:#f7c928;line-height:1}
        .fs-pts{letter-spacing:4px;opacity:.8}
        .fs-podium{display:flex;align-items:flex-end;justify-content:center;gap:2vw;margin-top:3vh;min-height:40vh}
        .fs-pod{width:min(26vw,300px);display:flex;flex-direction:column;align-items:center;justify-content:flex-end}
        .fs-pod-name{font-size:clamp(1.1rem,3.4vw,2.4rem);font-weight:900}
        .fs-pod-pts{color:#f7c928;font-weight:800;margin-bottom:1vh;font-size:clamp(1rem,2.4vw,1.6rem)}
        .fs-pod-block{width:100%;background:linear-gradient(#f7c928,#c18b29);border-radius:16px 16px 0 0;color:#222;
          font-size:clamp(2.5rem,8vw,5rem);display:flex;align-items:center;justify-content:center;
          transform-origin:bottom;animation:fsGrow .8s ease both}
        .fs-credits-window{height:60vh;overflow:hidden;margin-top:2vh;
          -webkit-mask-image:linear-gradient(transparent,#000 12%,#000 88%,transparent);
          mask-image:linear-gradient(transparent,#000 12%,#000 88%,transparent)}
        .fs-credits-scroll{animation:fsScroll 14s linear both}
        .fs-credits-team{font-size:clamp(1.6rem,4.5vw,3rem);font-weight:1000;color:#f7c928;margin:5vh 0 1vh}
        .fs-credits-name{font-size:clamp(1.2rem,3.4vw,2.2rem);font-weight:700;margin:.4em 0}
        .fs-confetti{position:absolute;inset:0;pointer-events:none;overflow:hidden}
        .fs-confetti span{position:absolute;top:-4vh;animation:fsFall linear infinite}
        .fs-controls{position:absolute;right:16px;bottom:14px;display:flex;gap:8px;opacity:.55;transition:opacity .2s}
        .fs-controls:hover{opacity:1}
        .fs-controls button{border:0;border-radius:10px;padding:.55em .9em;font:inherit;font-weight:800;
          background:#fff6dcdd;color:#13552a;cursor:pointer}
        .fs-bar{position:absolute;left:0;top:0;height:6px;background:#f7c928;transition:width .4s}
        .fs-bounce{animation:fsBounce 1.2s ease-in-out infinite}
        .fs-spin{animation:fsSpin 2.4s ease-in-out infinite}
        .fs-shake{animation:fsShake .5s linear infinite}
        @keyframes fsIn{from{opacity:0;transform:scale(.92)}to{opacity:1;transform:scale(1)}}
        @keyframes fsPop{from{opacity:0;transform:scale(.4) rotate(-6deg)}to{opacity:1;transform:scale(1) rotate(0)}}
        @keyframes fsGrow{from{transform:scaleY(0)}to{transform:scaleY(1)}}
        @keyframes fsBounce{0%,100%{transform:translateY(0)}50%{transform:translateY(-3vh)}}
        @keyframes fsSpin{0%,100%{transform:rotate(-8deg) scale(1)}50%{transform:rotate(8deg) scale(1.12)}}
        @keyframes fsShake{0%,100%{transform:translateX(0)}25%{transform:translateX(-10px) rotate(-4deg)}75%{transform:translateX(10px) rotate(4deg)}}
        @keyframes fsBlink{50%{opacity:.25}}
        @keyframes fsFall{to{top:108vh;rotate:720deg}}
        @keyframes fsScroll{from{transform:translateY(55vh)}to{transform:translateY(-100%)}}
      `}</style>

      <div className="fs-bar" style={{ width: (i / Math.max(stages.length - 1, 1)) * 100 + "%" }} />
      {stage.confetti && <Confetti key={stage.id} />}
      <div className="fs-stage" key={stage.id}>{stage.node}</div>

      <div className="fs-controls">
        {stage.id !== "end" && <button onClick={() => setI(x => Math.min(x + 1, stages.length - 1))}>⏭ Saltar</button>}
        <button onClick={() => setI(0)}>🔁 Repetir</button>
        <button onClick={onClose}>✖ Cerrar</button>
      </div>
    </div>
  );
}
