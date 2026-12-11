import { createClient } from "@supabase/supabase-js";
import { useEffect, useState } from "react";

export const sb = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY
);

export async function ensureAuth() {
  const { data } = await sb.auth.getSession();

  if (!data.session) {
    await sb.auth.signInAnonymously();
  }

  return (await sb.auth.getUser()).data.user?.id as string;
}

export function useGame(code: string) {
  const [s, set] = useState<any>({});

  useEffect(() => {
    if (!code) return;

    const load = async () => {
      const { data: g } = await sb
        .from("games")
        .select("*")
        .eq("code", code)
        .maybeSingle();

      if (!g) return;

      const [t, p, r, b, c, v, rx] = await Promise.all([
        sb.from("teams").select("*").eq("game_id", g.id).order("idx"),
        sb.from("players").select("*").eq("game_id", g.id).order("team_idx").order("turn_order"),
        sb.from("revealed").select("*").eq("game_id", g.id).eq("round_no", g.round_no).order("rank"),
        sb.from("buzzes").select("*").eq("game_id", g.id).order("at", { ascending: false }).limit(1),
        sb.from("captains").select("*").eq("game_id", g.id).eq("round_no", g.round_no),
        sb.from("captain_votes").select("*").eq("game_id", g.id).eq("round_no", g.round_no),
        sb.from("game_reactions").select("id,reaction,player_name,created_at").eq("game_id",g.id).order("created_at",{ascending:false}).limit(6)
      ]);

      // Al terminar la partida cargamos también el historial para los premios.
      let e: any[] = [], tp: any[] = [], d: any[] = [];
      if (g.phase === "finished") {
        const [ev, tx, du] = await Promise.all([
          sb.from("events").select("*").eq("game_id", g.id).order("id"),
          sb.from("taps").select("*").eq("game_id", g.id),
          sb.from("buzzes").select("*").eq("game_id", g.id).lt("round_no", 1000)
        ]);
        e = ev.data || [];
        tp = tx.data || [];
        d = du.data || [];
      }

      set({
        g,
        t: t.data || [],
        p: p.data || [],
        r: r.data || [],
        b: b.data?.[0],
        c: c.data || [],
        v: v.data || [],
        rx: rx.data || [],
        e,
        tp,
        d
      });
    };

    load();

    const ch = sb
      .channel("g" + code)
      .on("postgres_changes", { event: "*", schema: "public" }, load)
      .subscribe();

    const iv = setInterval(load, 5000);

    return () => {
      sb.removeChannel(ch);
      clearInterval(iv);
    };
  }, [code]);

  return s;
}
