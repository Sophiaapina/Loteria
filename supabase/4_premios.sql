-- 100 Piñas Dijeron · Etapa 4: historial de jugadas, toques del botón y premios finales
-- Ejecutar DESPUÉS de 1_schema.sql, 2_reglas.sql y 3_capitanes_y_rondas.sql.
-- Migración aditiva: no borra datos existentes.

begin;

-- =========================================================
-- HISTORIAL DE JUGADAS (quién contestó qué)
-- =========================================================
create table if not exists public.events (
  id bigint generated always as identity primary key,
  game_id uuid not null references public.games(id) on delete cascade,
  round_no integer not null,
  player_id uuid references public.players(id) on delete set null,
  kind text not null check (kind in ('correct','wrong','steal_ok','steal_fail')),
  points integer not null default 0,
  rank integer,
  turn_ms integer,
  created_at timestamptz not null default now()
);

create index if not exists events_game_idx on public.events (game_id);

alter table public.events enable row level security;
drop policy if exists events_read on public.events;
create policy events_read on public.events for select using (true);

-- =========================================================
-- TOQUES DEL BOTÓN (para el premio "El más enfadoso")
-- =========================================================
create table if not exists public.taps (
  game_id uuid not null references public.games(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  total integer not null default 0,
  rival_total integer not null default 0,   -- toques durante el turno del equipo rival
  primary key (game_id, player_id)
);

alter table public.taps enable row level security;
drop policy if exists taps_read on public.taps;
create policy taps_read on public.taps for select using (true);

grant select on public.events, public.taps to authenticated;

-- Los celulares mandan los toques en lotes (cada pocos segundos).
create or replace function public.add_taps(g uuid, n integer, rival integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  pid uuid;
  st text;
  n2 integer;
  r2 integer;
begin
  select status into st from public.games where id = g;
  if st is null or st not in ('playing','finished') then
    return;
  end if;

  select id into pid
  from public.players
  where game_id = g and user_id = auth.uid();

  if pid is null then
    return;
  end if;

  n2 := least(greatest(coalesce(n,0),0),200);       -- tope por lote
  r2 := least(greatest(coalesce(rival,0),0),n2);

  if n2 = 0 then
    return;
  end if;

  insert into public.taps (game_id, player_id, total, rival_total)
  values (g, pid, n2, r2)
  on conflict (game_id, player_id) do update
    set total = public.taps.total + excluded.total,
        rival_total = public.taps.rival_total + excluded.rival_total;
end;
$$;

revoke all on function public.add_taps(uuid,integer,integer) from public;
grant execute on function public.add_taps(uuid,integer,integer) to authenticated;

-- =========================================================
-- TIMBRE: SOLO EL DUELO REGISTRA TIMBRE
-- (la llave round_no*1000+turn_index se repetía y fallaba en silencio)
-- =========================================================
create or replace function public.buzz(g uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  gm public.games;
  me public.players;
  inserted_count integer;
begin
  select * into gm from public.games where id = g for update;

  select * into me
  from public.players
  where game_id = g and user_id = auth.uid();

  if not found or gm.status <> 'playing' then
    return false;
  end if;

  if gm.phase = 'duel' and gm.duel_open then
    if not exists (
      select 1 from public.captains
      where game_id = g
        and round_no = gm.round_no
        and team_idx = me.team_idx
        and player_id = me.id
    ) then
      return false;
    end if;

    insert into public.buzzes (game_id, round_no, player_id)
    values (g, gm.round_no, me.id)
    on conflict do nothing;

    get diagnostics inserted_count = row_count;

    if inserted_count = 1 then
      update public.games set duel_open = false where id = g;
      return true;
    end if;
  end if;

  return false;
end;
$$;

-- =========================================================
-- CALIFICAR: igual que antes, pero guarda quién contestó
-- =========================================================
create or replace function public.mark(g uuid, a uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  gm public.games;
  ans public.answers;
  other_team integer;
  other_captain uuid;
  ms integer;
begin
  if not public.is_admin(g) then
    raise exception 'No autorizado';
  end if;

  select * into gm from public.games where id = g for update;

  if gm.phase not in ('play','steal') then
    return;
  end if;

  other_team := 3 - gm.active_team;

  ms := case
    when gm.turn_started_at is null then null
    else (extract(epoch from (clock_timestamp() - gm.turn_started_at)) * 1000)::integer
  end;

  if a is not null then
    select * into ans
    from public.answers
    where id = a and question_id = gm.question_id;

    if not found then
      raise exception 'Respuesta inválida';
    end if;

    insert into public.revealed (game_id, round_no, answer_id, rank, text, points)
    values (g, gm.round_no, ans.id, ans.rank, ans.text, ans.points)
    on conflict do nothing;

    if not found then
      return;
    end if;

    insert into public.events (game_id, round_no, player_id, kind, points, rank, turn_ms)
    values (g, gm.round_no, gm.current_player,
            case when gm.phase = 'steal' then 'steal_ok' else 'correct' end,
            ans.points, ans.rank, ms);

    update public.games
    set round_points = round_points + ans.points
    where id = g;

    if gm.phase = 'steal' then
      perform public.award(g, other_team);
    elsif (
      select count(*) from public.revealed
      where game_id = g and round_no = gm.round_no
    ) >= gm.slot_count then
      perform public.award(g, gm.active_team);
    else
      perform public.advance(g);
    end if;

  elsif gm.phase = 'steal' then
    insert into public.events (game_id, round_no, player_id, kind, points, turn_ms)
    values (g, gm.round_no, gm.current_player, 'steal_fail', 0, ms);

    perform public.award(g, gm.active_team);

  else
    insert into public.events (game_id, round_no, player_id, kind, points, turn_ms)
    values (g, gm.round_no, gm.current_player, 'wrong', 0, ms);

    update public.games set strikes = strikes + 1 where id = g;

    if gm.strikes + 1 >= 3 then
      select player_id into other_captain
      from public.captains
      where game_id = g
        and round_no = gm.round_no
        and team_idx = other_team;

      if other_captain is null then
        raise exception 'No se encontró al capitán del equipo rival';
      end if;

      update public.games
      set phase = 'steal',
          current_player = other_captain,
          turn_started_at = clock_timestamp()
      where id = g;
    else
      perform public.advance(g);
    end if;
  end if;
end;
$$;

grant execute on function public.buzz(uuid) to authenticated;
grant execute on function public.mark(uuid,uuid) to authenticated;

commit;
