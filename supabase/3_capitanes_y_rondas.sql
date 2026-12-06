-- 100 Piñas Dijeron: capitanes, votaciones, rondas y temporizador
-- Migración aditiva: conserva las tablas y los datos existentes.

begin;

-- =========================================================
-- CONFIGURACIÓN DE PARTIDA
-- =========================================================

alter table public.games
  add column if not exists round_limit integer not null default 5,
  add column if not exists round_seconds integer not null default 25,
  add column if not exists turn_started_at timestamptz;

alter table public.games
  drop constraint if exists games_round_limit_check;

alter table public.games
  add constraint games_round_limit_check
  check (round_limit between 1 and 20);

alter table public.games
  drop constraint if exists games_round_seconds_check;

alter table public.games
  add constraint games_round_seconds_check
  check (round_seconds between 5 and 120);

-- =========================================================
-- CAPITANES Y VOTACIONES
-- =========================================================

create table if not exists public.captain_votes (
  game_id uuid not null references public.games(id) on delete cascade,
  round_no integer not null,
  team_idx integer not null check (team_idx in (1,2)),
  voter_id uuid not null references public.players(id) on delete cascade,
  candidate_id uuid not null references public.players(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (game_id, round_no, voter_id)
);

create table if not exists public.captains (
  game_id uuid not null references public.games(id) on delete cascade,
  round_no integer not null,
  team_idx integer not null check (team_idx in (1,2)),
  player_id uuid not null references public.players(id) on delete cascade,
  vote_count integer not null default 0,
  tie_broken boolean not null default false,
  primary key (game_id, round_no, team_idx),
  unique (game_id, round_no, player_id)
);

alter table public.captain_votes enable row level security;
alter table public.captains enable row level security;

drop policy if exists captain_votes_read on public.captain_votes;
create policy captain_votes_read on public.captain_votes
  for select using (true);

drop policy if exists captains_read on public.captains;
create policy captains_read on public.captains
  for select using (true);

-- Publicación realtime para sincronizar teléfonos y tablero.
do $$
begin
  alter publication supabase_realtime add table public.captain_votes;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.captains;
exception when duplicate_object then null;
end $$;

-- =========================================================
-- ELEGIR LÍMITE DE RONDAS
-- =========================================================

create or replace function public.set_round_limit(g uuid, n integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin(g) then
    raise exception 'No autorizado';
  end if;

  if n < 1 or n > 20 then
    raise exception 'El número de rondas debe estar entre 1 y 20';
  end if;

  update public.games
  set round_limit = n
  where id = g and status = 'lobby';

  if not found then
    raise exception 'Solo puedes configurar las rondas antes de empezar';
  end if;
end;
$$;

-- =========================================================
-- INICIAR PARTIDA Y REPARTIR EQUIPOS
-- =========================================================

create or replace function public.start_game(g uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  total_players integer;
begin
  if not public.is_admin(g) then
    raise exception 'No autorizado';
  end if;

  select count(*) into total_players
  from public.players
  where game_id = g;

  if total_players < 2 then
    raise exception 'Se necesitan al menos dos jugadores';
  end if;

  with shuffled as (
    select id,
           row_number() over (order by random()) as rn
    from public.players
    where game_id = g
  )
  update public.players p
  set team_idx = 1 + (s.rn % 2)::int,
      turn_order = ((s.rn - 1) / 2)::int
  from shuffled s
  where p.id = s.id;

  update public.games
  set status = 'playing',
      phase = 'lobby',
      round_no = 0,
      round_points = 0,
      strikes = 0,
      active_team = null,
      current_player = null,
      duel_open = false,
      turn_started_at = null
  where id = g;
end;
$$;

-- =========================================================
-- INICIAR RONDA: AHORA COMIENZA LA VOTACIÓN
-- =========================================================

create or replace function public.start_round(g uuid, q uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  gm public.games;
  question_row public.questions;
  answer_total integer;
  next_round integer;
begin
  if not public.is_admin(g) then
    raise exception 'No autorizado';
  end if;

  select * into gm
  from public.games
  where id = g
  for update;

  if gm.status <> 'playing' then
    raise exception 'La partida no está activa';
  end if;

  if gm.phase not in ('lobby','round_end') then
    raise exception 'La ronda actual todavía no termina';
  end if;

  next_round := gm.round_no + 1;

  if next_round > gm.round_limit then
    raise exception 'Ya se alcanzó el límite de rondas';
  end if;

  select * into question_row
  from public.questions
  where id = q and owner = auth.uid() and active = true;

  if not found then
    raise exception 'Pregunta inválida o inactiva';
  end if;

  select count(*) into answer_total
  from public.answers
  where question_id = q;

  if answer_total < 1 then
    raise exception 'La pregunta no tiene respuestas';
  end if;

  delete from public.captain_votes
  where game_id = g and round_no = next_round;

  delete from public.captains
  where game_id = g and round_no = next_round;

  update public.games
  set round_no = next_round,
      question_id = q,
      question_text = question_row.text,
      slot_count = answer_total,
      phase = 'captain_vote',
      duel_open = false,
      strikes = 0,
      round_points = 0,
      active_team = null,
      current_player = null,
      turn_index = 0,
      turn_started_at = null,
      status = 'playing'
  where id = g;
end;
$$;

-- =========================================================
-- VOTAR POR EL CAPITÁN DEL EQUIPO
-- Cada jugador vota una sola vez por ronda.
-- Los empates se resuelven aleatoriamente.
-- =========================================================

create or replace function public.vote_captain(g uuid, candidate uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  gm public.games;
  me public.players;
  chosen public.players;
  team_total integer;
  vote_total integer;
  winner_id uuid;
  winner_votes integer;
  tied_count integer;
begin
  select * into gm
  from public.games
  where id = g
  for update;

  if not found or gm.status <> 'playing' or gm.phase <> 'captain_vote' then
    raise exception 'La votación no está abierta';
  end if;

  select * into me
  from public.players
  where game_id = g and user_id = auth.uid();

  if not found or me.team_idx not in (1,2) then
    raise exception 'No perteneces a un equipo de esta partida';
  end if;

  select * into chosen
  from public.players
  where id = candidate
    and game_id = g
    and team_idx = me.team_idx;

  if not found then
    raise exception 'Debes votar por alguien de tu propio equipo';
  end if;

  if exists (
    select 1 from public.captains
    where game_id = g
      and round_no = gm.round_no
      and team_idx = me.team_idx
  ) then
    raise exception 'Tu equipo ya eligió capitán';
  end if;

  insert into public.captain_votes
    (game_id, round_no, team_idx, voter_id, candidate_id)
  values
    (g, gm.round_no, me.team_idx, me.id, candidate)
  on conflict (game_id, round_no, voter_id) do nothing;

  if not found then
    raise exception 'Ya registraste tu voto';
  end if;

  select count(*) into team_total
  from public.players
  where game_id = g and team_idx = me.team_idx;

  select count(*) into vote_total
  from public.captain_votes
  where game_id = g
    and round_no = gm.round_no
    and team_idx = me.team_idx;

  -- La elección se cierra únicamente cuando todos votaron.
  if vote_total = team_total then
    select count(*) into tied_count
    from (
      select candidate_id, count(*) as votes
      from public.captain_votes
      where game_id = g
        and round_no = gm.round_no
        and team_idx = me.team_idx
      group by candidate_id
      having count(*) = (
        select max(vote_count)
        from (
          select count(*) as vote_count
          from public.captain_votes
          where game_id = g
            and round_no = gm.round_no
            and team_idx = me.team_idx
          group by candidate_id
        ) totals
      )
    ) tied;

    select candidate_id, count(*)::integer
    into winner_id, winner_votes
    from public.captain_votes
    where game_id = g
      and round_no = gm.round_no
      and team_idx = me.team_idx
    group by candidate_id
    order by count(*) desc, random()
    limit 1;

    insert into public.captains
      (game_id, round_no, team_idx, player_id, vote_count, tie_broken)
    values
      (g, gm.round_no, me.team_idx, winner_id, winner_votes, tied_count > 1);
  end if;

  -- Cuando ambos equipos tienen capitán, comienza el duelo.
  if (
    select count(*) from public.captains
    where game_id = g and round_no = gm.round_no
  ) = 2 then
    update public.games
    set phase = 'duel',
        duel_open = true,
        turn_started_at = null
    where id = g;
  end if;
end;
$$;

-- =========================================================
-- TIMBRE: EN EL DUELO SOLO PUEDEN PARTICIPAR LOS CAPITANES
-- En juego normal solo puede pulsar el jugador habilitado.
-- En robo solo puede pulsar el capitán rival.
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
  select * into gm
  from public.games
  where id = g
  for update;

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

    return false;
  end if;

  if gm.phase = 'play' and gm.current_player = me.id then
    insert into public.buzzes (game_id, round_no, player_id)
    values (g, gm.round_no * 1000 + gm.turn_index, me.id)
    on conflict do nothing;

    get diagnostics inserted_count = row_count;
    return inserted_count = 1;
  end if;

  if gm.phase = 'steal' and gm.current_player = me.id then
    if not exists (
      select 1 from public.captains
      where game_id = g
        and round_no = gm.round_no
        and player_id = me.id
    ) then
      return false;
    end if;

    insert into public.buzzes (game_id, round_no, player_id)
    values (g, gm.round_no * 1000 + gm.turn_index, me.id)
    on conflict do nothing;

    get diagnostics inserted_count = row_count;
    return inserted_count = 1;
  end if;

  return false;
end;
$$;

-- =========================================================
-- ASIGNAR EQUIPO QUE JUEGA DESPUÉS DEL DUELO
-- El administrador decide el resultado del duelo.
-- =========================================================

create or replace function public.set_turn(g uuid, t integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  first_player uuid;
begin
  if not public.is_admin(g) then
    raise exception 'No autorizado';
  end if;

  if t not in (1,2) then
    raise exception 'Equipo inválido';
  end if;

  if not exists (
    select 1 from public.captains
    where game_id = g
      and round_no = (select round_no from public.games where id = g)
      and team_idx in (1,2)
  ) then
    raise exception 'Primero deben elegirse ambos capitanes';
  end if;

  select id into first_player
  from public.players
  where game_id = g and team_idx = t
  order by turn_order
  limit 1;

  if first_player is null then
    raise exception 'El equipo no tiene jugadores';
  end if;

  update public.games
  set phase = 'play',
      active_team = t,
      turn_index = 0,
      strikes = 0,
      duel_open = false,
      current_player = first_player,
      turn_started_at = clock_timestamp()
  where id = g;
end;
$$;

-- =========================================================
-- AVANZAR AL SIGUIENTE JUGADOR
-- El administrador lo activa al calificar una respuesta.
-- El temporizador nunca avanza automáticamente.
-- =========================================================

create or replace function public.advance(g uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  gm public.games;
  cnt integer;
  next_player uuid;
  next_index integer;
begin
  if not public.is_admin(g) then
    raise exception 'No autorizado';
  end if;

  select * into gm
  from public.games
  where id = g
  for update;

  if gm.phase <> 'play' then
    return;
  end if;

  select count(*) into cnt
  from public.players
  where game_id = g and team_idx = gm.active_team;

  if cnt = 0 then
    raise exception 'El equipo no tiene jugadores';
  end if;

  next_index := (gm.turn_index + 1) % cnt;

  select id into next_player
  from public.players
  where game_id = g and team_idx = gm.active_team
  order by turn_order
  offset next_index
  limit 1;

  update public.games
  set turn_index = next_index,
      current_player = next_player,
      turn_started_at = clock_timestamp()
  where id = g;
end;
$$;

-- =========================================================
-- ENTREGAR PUNTOS Y COMPROBAR FIN DE PARTIDA
-- Gana quien llegue a 500 o quien tenga más puntos
-- al terminar la última ronda.
-- =========================================================

create or replace function public.award(g uuid, t integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  gm public.games;
  score_one integer;
  score_two integer;
  final_winner integer;
begin
  if not public.is_admin(g) then
    raise exception 'No autorizado';
  end if;

  if t not in (1,2) then
    raise exception 'Equipo inválido';
  end if;

  select * into gm
  from public.games
  where id = g
  for update;

  if gm.phase not in ('play','steal') then
    return;
  end if;

  update public.teams
  set score = score + gm.round_points
  where game_id = g and idx = t;

  select score into score_one
  from public.teams where game_id = g and idx = 1;

  select score into score_two
  from public.teams where game_id = g and idx = 2;

  final_winner := null;

  if greatest(coalesce(score_one,0), coalesce(score_two,0)) >= gm.target_score then
    if coalesce(score_one,0) > coalesce(score_two,0) then
      final_winner := 1;
    elsif coalesce(score_two,0) > coalesce(score_one,0) then
      final_winner := 2;
    end if;

    update public.games
    set phase = 'finished',
        status = 'finished',
        winner_team = final_winner,
        current_player = null,
        turn_started_at = null,
        active_team = t
    where id = g;

  elsif gm.round_no >= gm.round_limit then
    if coalesce(score_one,0) > coalesce(score_two,0) then
      final_winner := 1;
    elsif coalesce(score_two,0) > coalesce(score_one,0) then
      final_winner := 2;
    end if;

    update public.games
    set phase = 'finished',
        status = 'finished',
        winner_team = final_winner,
        current_player = null,
        turn_started_at = null,
        active_team = t
    where id = g;

  else
    update public.games
    set phase = 'round_end',
        current_player = null,
        turn_started_at = null,
        active_team = t
    where id = g;
  end if;
end;
$$;

-- =========================================================
-- CALIFICAR RESPUESTAS
-- a = respuesta correcta; null = respuesta incorrecta.
-- El administrador decide siempre, incluso si el tiempo acabó.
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
begin
  if not public.is_admin(g) then
    raise exception 'No autorizado';
  end if;

  select * into gm
  from public.games
  where id = g
  for update;

  if gm.phase not in ('play','steal') then
    return;
  end if;

  other_team := 3 - gm.active_team;

  if a is not null then
    select * into ans
    from public.answers
    where id = a and question_id = gm.question_id;

    if not found then
      raise exception 'Respuesta inválida';
    end if;

    insert into public.revealed
      (game_id, round_no, answer_id, rank, text, points)
    values
      (g, gm.round_no, ans.id, ans.rank, ans.text, ans.points)
    on conflict do nothing;

    if not found then
      return;
    end if;

    update public.games
    set round_points = round_points + ans.points
    where id = g;

    if gm.phase = 'steal' then
      -- Robo correcto: los puntos van al equipo que robó.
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
    -- Robo incorrecto: los puntos se quedan con el equipo original.
    perform public.award(g, gm.active_team);

  else
    update public.games
    set strikes = strikes + 1
    where id = g;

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

-- =========================================================
-- PERMISOS
-- =========================================================

grant select on public.captain_votes, public.captains to authenticated;

grant execute on function public.set_round_limit(uuid,integer) to authenticated;
grant execute on function public.start_game(uuid) to authenticated;
grant execute on function public.start_round(uuid,uuid) to authenticated;
grant execute on function public.vote_captain(uuid,uuid) to authenticated;
grant execute on function public.buzz(uuid) to authenticated;
grant execute on function public.set_turn(uuid,integer) to authenticated;

-- La administración del avance y la puntuación ocurre dentro de mark/award.
revoke execute on function public.advance(uuid) from authenticated;
revoke execute on function public.award(uuid,integer) from authenticated;

commit;
