-- 100 Piñas Dijeron: control manual de pantallas y apertura/cierre de votación.
-- Migración aditiva: no borra partidas, jugadores, preguntas, respuestas ni puntuaciones.
begin;

alter table public.games
  add column if not exists tv_screen text not null default 'rules';

-- Conserva una vista coherente para partidas que ya existían al instalar la migración.
update public.games
set tv_screen = case
  when phase = 'captain_vote' then 'vote'
  when phase = 'question' then 'question'
  when phase in ('lobby') then 'rules'
  else 'game'
end;

alter table public.games
  drop constraint if exists games_tv_screen_check;
alter table public.games
  add constraint games_tv_screen_check
  check (tv_screen in ('rules','question','vote','game'));

-- La partida inicia mostrando reglas en la TV. La fase de juego sigue siendo lobby
-- hasta que el administrador prepare una pregunta.
create or replace function public.start_game(g uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare total_players integer;
begin
  if not public.is_admin(g) then raise exception 'No autorizado'; end if;
  select count(*) into total_players from public.players where game_id = g;
  if total_players < 2 then raise exception 'Se necesitan al menos dos jugadores'; end if;

  with shuffled as (
    select id, row_number() over (order by random()) as rn
    from public.players where game_id = g
  )
  update public.players p
  set team_idx = 1 + (s.rn % 2)::int,
      turn_order = ((s.rn - 1) / 2)::int
  from shuffled s where p.id = s.id;

  update public.games
  set status='playing', phase='lobby', round_no=0, round_points=0,
      strikes=0, active_team=null, current_player=null, duel_open=false,
      turn_started_at=null, tv_screen='rules'
  where id=g;
end;
$$;

-- Elegir una pregunta solo la prepara y la muestra; no abre la votación.
create or replace function public.prepare_round(g uuid, q uuid)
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
  if not public.is_admin(g) then raise exception 'No autorizado'; end if;

  select * into gm from public.games where id=g for update;
  if gm.status <> 'playing' then raise exception 'La partida no está activa'; end if;
  if gm.phase not in ('lobby','round_end') then
    raise exception 'La ronda actual todavía no termina';
  end if;

  next_round := gm.round_no + 1;
  if next_round > gm.round_limit then raise exception 'Ya se alcanzó el límite de rondas'; end if;

  select * into question_row from public.questions
  where id=q and owner=auth.uid() and active=true;
  if not found then raise exception 'Pregunta inválida o inactiva'; end if;

  select count(*) into answer_total from public.answers where question_id=q;
  if answer_total < 1 then raise exception 'La pregunta no tiene respuestas'; end if;

  delete from public.captain_votes where game_id=g and round_no=next_round;
  delete from public.captains where game_id=g and round_no=next_round;

  update public.games
  set round_no=next_round, question_id=q, question_text=question_row.text,
      slot_count=answer_total, phase='question', duel_open=false,
      strikes=0, round_points=0, active_team=null, current_player=null,
      turn_index=0, turn_started_at=null, status='playing', tv_screen='question'
  where id=g;
end;
$$;

-- El administrador puede cambiar la pantalla sin modificar la fase de juego.
create or replace function public.set_tv_screen(g uuid, s text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare gm public.games;
begin
  if not public.is_admin(g) then raise exception 'No autorizado'; end if;
  if s not in ('rules','question','vote','game') then
    raise exception 'Pantalla inválida';
  end if;
  select * into gm from public.games where id=g;
  if not found then raise exception 'Partida inexistente'; end if;

  if s='question' and gm.question_id is null then
    raise exception 'Primero selecciona una pregunta';
  end if;
  if s='vote' and gm.phase <> 'captain_vote' then
    raise exception 'La votación no está abierta';
  end if;
  if s='game' and gm.phase in ('lobby','question','captain_vote') then
    raise exception 'El juego todavía no está en duelo o en turno';
  end if;

  update public.games set tv_screen=s where id=g;
end;
$$;

-- Mantener compatibilidad con clientes antiguos: start_round ahora solo prepara la pregunta.
create or replace function public.start_round(g uuid, q uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.prepare_round(g,q);
end;
$$;

-- Apertura explícita: antes de esta llamada los teléfonos no muestran opciones de voto.
create or replace function public.open_captain_vote(g uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin(g) then raise exception 'No autorizado'; end if;
  update public.games
  set phase='captain_vote', tv_screen='vote'
  where id=g and status='playing' and phase='question';
  if not found then raise exception 'Primero muestra una pregunta para abrir la votación'; end if;
end;
$$;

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

  -- El cierre de la votación y el inicio del duelo los controla el administrador.
end;
$$;


-- El administrador cierra la votación cuando ambos equipos tienen capitán.
create or replace function public.close_captain_vote(g uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare gm public.games; captain_total integer;
begin
  if not public.is_admin(g) then raise exception 'No autorizado'; end if;
  select * into gm from public.games where id=g for update;
  if not found or gm.status <> 'playing' or gm.phase <> 'captain_vote' then
    raise exception 'La votación no está abierta';
  end if;

  select count(*) into captain_total from public.captains
  where game_id=g and round_no=gm.round_no and team_idx in (1,2);
  if captain_total <> 2 then
    raise exception 'Ambos equipos deben terminar de votar antes de cerrar';
  end if;

  update public.games
  set phase='duel', duel_open=true, turn_started_at=null, tv_screen='game'
  where id=g;
end;
$$;

grant execute on function public.prepare_round(uuid,uuid) to authenticated;
grant execute on function public.start_round(uuid,uuid) to authenticated;
grant execute on function public.set_tv_screen(uuid,text) to authenticated;
grant execute on function public.open_captain_vote(uuid) to authenticated;
grant execute on function public.close_captain_vote(uuid) to authenticated;
grant execute on function public.vote_captain(uuid,uuid) to authenticated;

commit;
