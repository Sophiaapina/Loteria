// Cálculo de premios finales. Todo se obtiene de los datos del juego (sin IA).

export type Award = {
  id: string;
  emoji: string;
  title: string;
  blurb: string;       // frase para la pantalla de suspenso
  winners: any[];      // jugadores empatados en el premio
  stat: string;        // dato que se muestra al revelar
};

type Row = { player: any; value: number; extra?: any };

// Devuelve a todos los que empatan en el mejor valor (más alto o más bajo).
function best(rows: Row[], dir: "max" | "min" = "max"): Row[] {
  if (!rows.length) return [];
  const target = rows.reduce(
    (m, r) => (dir === "max" ? Math.max(m, r.value) : Math.min(m, r.value)),
    dir === "max" ? -Infinity : Infinity
  );
  return rows.filter(r => r.value === target);
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const seconds = (ms: number) => (ms / 1000).toFixed(1).replace(/\.0$/, "") + " s";

export function computeAwards(players: any[], events: any[], taps: any[], duels: any[]): Award[] {
  const awards: Award[] = [];

  const per = players.map(player => {
    const ev = events.filter(e => e.player_id === player.id);
    const ok = ev.filter(e => e.kind === "correct" || e.kind === "steal_ok");
    const bad = ev.filter(e => e.kind === "wrong" || e.kind === "steal_fail");
    const tp = taps.find(t => t.player_id === player.id);
    return {
      player,
      ev,
      ok,
      bad,
      attempts: ev.length,
      points: ok.reduce((s, e) => s + (e.points || 0), 0),
      steals: ev.filter(e => e.kind === "steal_ok").length,
      rivalTaps: tp?.rival_total || 0,
      totalTaps: tp?.total || 0,
      duels: duels.filter(d => d.player_id === player.id).length
    };
  });

  const add = (a: Omit<Award, "winners"> & { rows: Row[] }) => {
    if (!a.rows.length) return;
    const { rows, ...rest } = a;
    awards.push({ ...rest, winners: rows.map(r => r.player) });
  };

  // 🧠 Cerebro de la noche: más respuestas correctas
  {
    const w = best(per.filter(x => x.ok.length > 0).map(x => ({ player: x.player, value: x.ok.length })));
    add({
      id: "cerebro", emoji: "🧠", title: "CEREBRO DE LA NOCHE",
      blurb: "Quien más respuestas acertó…",
      stat: w.length ? plural(w[0].value, "respuesta correcta", "respuestas correctas") : "",
      rows: w
    });
  }

  // 🎯 Francotirador: mejor porcentaje (mínimo 2 intentos)
  {
    const cand = per.filter(x => x.attempts >= 2).map(x => ({
      player: x.player,
      value: Math.round((x.ok.length / x.attempts) * 100),
      extra: x
    }));
    const w = best(cand).filter(r => r.value > 0);
    add({
      id: "francotirador", emoji: "🎯", title: "FRANCOTIRADOR",
      blurb: "Puntería de campeón…",
      stat: w.length ? `${w[0].value}% de aciertos (${w[0].extra.ok.length} de ${w[0].extra.attempts})` : "",
      rows: w
    });
  }

  // 💰 Mina de oro: más puntos aportados
  {
    const w = best(per.filter(x => x.points > 0).map(x => ({ player: x.player, value: x.points })));
    add({
      id: "mina", emoji: "💰", title: "MINA DE ORO",
      blurb: "Quien más puntos le aportó a su equipo…",
      stat: w.length ? `${w[0].value} puntos aportados` : "",
      rows: w
    });
  }

  // 😈 El más enfadoso: más toques durante el turno del equipo rival
  {
    const w = best(per.filter(x => x.rivalTaps >= 5).map(x => ({ player: x.player, value: x.rivalTaps })));
    add({
      id: "enfadoso", emoji: "😈", title: "EL MÁS ENFADOSO",
      blurb: "Quien más molestó al otro equipo con el botón…",
      stat: w.length ? `${w[0].value} toques en turno rival` : "",
      rows: w
    });
  }

  // 🦹 Ladrón de Piñas: más robos exitosos
  {
    const w = best(per.filter(x => x.steals > 0).map(x => ({ player: x.player, value: x.steals })));
    add({
      id: "ladron", emoji: "🦹", title: "LADRÓN DE PIÑAS",
      blurb: "Con las manos en la piña…",
      stat: w.length ? plural(w[0].value, "robo exitoso", "robos exitosos") : "",
      rows: w
    });
  }

  // 🍍 Premio Pifia: más ✘
  {
    const w = best(per.filter(x => x.bad.length > 0).map(x => ({ player: x.player, value: x.bad.length })));
    add({
      id: "pifia", emoji: "🍍", title: "PREMIO PIFIA",
      blurb: "Con todo el cariño del mundo…",
      stat: w.length ? plural(w[0].value, "respuesta fallida", "respuestas falladas") : "",
      rows: w
    });
  }

  // ⚡ Rayo y 🐢 Tortuga: respuesta correcta más rápida / respuesta más lenta
  {
    const timed = events.filter(e => e.turn_ms != null && e.turn_ms >= 0 && e.player_id);
    const fast = timed.filter(e => e.kind === "correct" || e.kind === "steal_ok");
    if (fast.length) {
      const min = Math.min(...fast.map(e => e.turn_ms));
      const ids = Array.from(new Set(fast.filter(e => e.turn_ms === min).map(e => e.player_id)));
      add({
        id: "rayo", emoji: "⚡", title: "RAYO",
        blurb: "La respuesta correcta más veloz…",
        stat: `${seconds(min)} en acertar`,
        rows: ids.map(id => ({ player: players.find(p => p.id === id), value: min })).filter(r => r.player)
      });
    }
    if (timed.length) {
      const max = Math.max(...timed.map(e => e.turn_ms));
      const ids = Array.from(new Set(timed.filter(e => e.turn_ms === max).map(e => e.player_id)));
      add({
        id: "tortuga", emoji: "🐢", title: "TORTUGA",
        blurb: "Quien se tomó todo el tiempo del mundo…",
        stat: `${seconds(max)} para responder`,
        rows: ids.map(id => ({ player: players.find(p => p.id === id), value: max })).filter(r => r.player)
      });
    }
  }

  // 👑 Capitán estrella: más duelos de timbre ganados
  {
    const w = best(per.filter(x => x.duels > 0).map(x => ({ player: x.player, value: x.duels })));
    add({
      id: "capitan", emoji: "👑", title: "CAPITÁN ESTRELLA",
      blurb: "El dedo más rápido del oeste…",
      stat: w.length ? plural(w[0].value, "duelo ganado", "duelos ganados") : "",
      rows: w
    });
  }

  return awards;
}

// Top 3 de jugadores por puntos aportados (para el podio).
export function topPlayers(players: any[], events: any[], limit = 3) {
  return players
    .map(player => ({
      player,
      points: events
        .filter(e => e.player_id === player.id && (e.kind === "correct" || e.kind === "steal_ok"))
        .reduce((s, e) => s + (e.points || 0), 0)
    }))
    .filter(x => x.points > 0)
    .sort((a, b) => b.points - a.points)
    .slice(0, limit);
}
