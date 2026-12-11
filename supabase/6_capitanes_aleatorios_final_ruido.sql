-- 100 Piñas Dijeron: capitanes aleatorios, cierre manual, TV y ruido de la afición.
-- Migración aditiva. No elimina partidas, jugadores, preguntas, respuestas ni puntuaciones.
begin;

alter table public.games
  add column if not exists noise_pulse bigint not null default 0,
  add column if not exists noise_at timestamptz;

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

  -- La primera ronda conserva la votación familiar.
  -- Desde la segunda, se asigna al azar un capitán distinto por equipo para ese duelo.
  if next_round > 1 then
    insert into public.captains
      (game_id, round_no, team_idx, player_id, vote_count, tie_broken)
    select g, next_round, picked.team_idx, picked.id, 0, false
    from (
      select distinct on (team_idx) team_idx, id
      from public.players
      where game_id=g and team_idx in (1,2)
      order by team_idx, random()
    ) picked;
  end if;
end;
$$;


-- Solo la primera ronda permite votar por capitanes.
create or replace function public.open_captain_vote(g uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare gm public.games;
begin
  if not public.is_admin(g) then raise exception 'No autorizado'; end if;
  select * into gm from public.games where id=g for update;
  if not found or gm.status <> 'playing' or gm.phase <> 'question' or gm.round_no <> 1 then
    raise exception 'La votación de capitanes solo se abre en la primera ronda';
  end if;
  update public.games set phase='captain_vote', tv_screen='vote' where id=g;
end;
$$;

-- En rondas posteriores, los capitanes ya fueron sorteados al preparar la pregunta.
create or replace function public.start_round_duel(g uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare gm public.games; captain_total integer;
begin
  if not public.is_admin(g) then raise exception 'No autorizado'; end if;
  select * into gm from public.games where id=g for update;
  if not found or gm.status <> 'playing' or gm.phase <> 'question' or gm.round_no <= 1 then
    raise exception 'Esta acción es para iniciar el duelo de las rondas posteriores a la primera';
  end if;
  select count(*) into captain_total from public.captains
  where game_id=g and round_no=gm.round_no and team_idx in (1,2);
  if captain_total <> 2 then raise exception 'No se pudieron sortear ambos capitanes'; end if;
  update public.games set phase='duel', duel_open=true, turn_started_at=null, tv_screen='game' where id=g;
end;
$$;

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
  if not found or gm.status <> 'playing' or gm.phase <> 'captain_vote' or gm.round_no <> 1 then
    raise exception 'La votación inicial no está abierta';
  end if;
  select count(*) into captain_total from public.captains
  where game_id=g and round_no=gm.round_no and team_idx in (1,2);
  if captain_total <> 2 then raise exception 'Ambos equipos deben terminar de votar antes de cerrar'; end if;
  update public.games set phase='duel', duel_open=true, turn_started_at=null, tv_screen='game' where id=g;
end;
$$;

-- El presentador puede terminar la partida en cualquier momento y lanzar el video final.
create or replace function public.finish_game(g uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare score_one integer; score_two integer; winner integer;
begin
  if not public.is_admin(g) then raise exception 'No autorizado'; end if;
  select score into score_one from public.teams where game_id=g and idx=1;
  select score into score_two from public.teams where game_id=g and idx=2;
  if score_one is null or score_two is null then raise exception 'No se encontraron los equipos'; end if;
  winner := case when score_one > score_two then 1 when score_two > score_one then 2 else null end;
  update public.games
  set status='finished', phase='finished', winner_team=winner,
      current_player=null, turn_started_at=null, duel_open=false, tv_screen='game'
  where id=g and status <> 'finished';
  if not found then raise exception 'La partida ya terminó'; end if;
end;
$$;

-- Botón de afición: solo el equipo rival puede activarlo durante juego/robo.
-- Limita la señal compartida a una cada 300 ms para evitar saturar el realtime.
create or replace function public.make_noise(g uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare gm public.games; me public.players;
begin
  select * into gm from public.games where id=g for update;
  if not found or gm.status <> 'playing' then return false; end if;
  select * into me from public.players where game_id=g and user_id=auth.uid();
  if not found or me.team_idx not in (1,2) then return false; end if;
  if not (
    (gm.phase='play' and me.team_idx <> gm.active_team) or
    (gm.phase='steal' and me.team_idx = gm.active_team)
  ) then
    return false;
  end if;
  if gm.noise_at is not null and gm.noise_at > clock_timestamp() - interval '300 milliseconds' then
    return false;
  end if;
  update public.games
  set noise_pulse=coalesce(noise_pulse,0)+1, noise_at=clock_timestamp()
  where id=g;
  return true;
end;
$$;

grant execute on function public.open_captain_vote(uuid) to authenticated;
grant execute on function public.start_round_duel(uuid) to authenticated;
grant execute on function public.close_captain_vote(uuid) to authenticated;
grant execute on function public.finish_game(uuid) to authenticated;
grant execute on function public.make_noise(uuid) to authenticated;

commit;
