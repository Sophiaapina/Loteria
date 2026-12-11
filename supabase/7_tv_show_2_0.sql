-- 100 Piñas Dijeron 2.0: editor transaccional, rondas multiplicadoras y reacciones.
-- Migración aditiva: conserva partidas y contenido existentes.
begin;

alter table public.games
  add column if not exists round_multiplier integer not null default 1,
  add column if not exists crowd_pulse bigint not null default 0,
  add column if not exists crowd_kind text not null default '👏';

alter table public.games drop constraint if exists games_round_multiplier_check;
alter table public.games add constraint games_round_multiplier_check
  check (round_multiplier in (1,2,3));

-- Guardar/editar una pregunta y todas sus respuestas en una sola transacción.
create or replace function public.save_question(
  p_question_id uuid,
  p_text text,
  p_category text,
  p_answers jsonb
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  qid uuid;
  item jsonb;
  answer_rank integer := 0;
begin
  if auth.uid() is null then raise exception 'Debes iniciar sesión'; end if;
  if nullif(trim(p_text),'') is null then raise exception 'La pregunta no puede estar vacía'; end if;
  if jsonb_typeof(p_answers) <> 'array' or jsonb_array_length(p_answers) < 1 then
    raise exception 'Agrega al menos una respuesta';
  end if;

  if p_question_id is null then
    insert into public.questions(owner, text, category)
    values(auth.uid(), trim(p_text), coalesce(nullif(trim(p_category),''),'General'))
    returning id into qid;
  else
    update public.questions
    set text=trim(p_text), category=coalesce(nullif(trim(p_category),''),'General')
    where id=p_question_id and owner=auth.uid()
    returning id into qid;
    if qid is null then raise exception 'No tienes permiso para editar esta pregunta'; end if;
    delete from public.answers where question_id=qid;
  end if;

  for item in select value from jsonb_array_elements(p_answers)
  loop
    answer_rank := answer_rank + 1;
    if nullif(trim(item->>'text'),'') is null
      or coalesce((item->>'points')::integer,-1) < 0 then
      raise exception 'Cada respuesta necesita texto y puntos válidos';
    end if;
    insert into public.answers(question_id,text,points,rank)
    values(qid,trim(item->>'text'),(item->>'points')::integer,answer_rank);
  end loop;
  return qid;
end;
$$;

create or replace function public.set_round_multiplier(g uuid, m integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin(g) then raise exception 'No autorizado'; end if;
  if m not in (1,2,3) then raise exception 'Multiplicador inválido'; end if;
  update public.games set round_multiplier=m
  where id=g and status='playing' and phase in ('lobby','round_end','question');
  if not found then raise exception 'El multiplicador solo puede cambiarse antes de comenzar el duelo'; end if;
end;
$$;

-- Entregar puntos respetando el multiplicador configurado por el presentador.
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
  if not public.is_admin(g) then raise exception 'No autorizado'; end if;
  if t not in (1,2) then raise exception 'Equipo inválido'; end if;
  select * into gm from public.games where id=g for update;
  if gm.phase not in ('play','steal') then return; end if;

  update public.teams
  set score=score+(gm.round_points * coalesce(gm.round_multiplier,1))
  where game_id=g and idx=t;

  select score into score_one from public.teams where game_id=g and idx=1;
  select score into score_two from public.teams where game_id=g and idx=2;
  final_winner:=null;

  if greatest(coalesce(score_one,0),coalesce(score_two,0)) >= gm.target_score
    or gm.round_no >= gm.round_limit then
    if coalesce(score_one,0)>coalesce(score_two,0) then final_winner:=1;
    elsif coalesce(score_two,0)>coalesce(score_one,0) then final_winner:=2;
    end if;
    update public.games set phase='finished',status='finished',winner_team=final_winner,
      current_player=null,turn_started_at=null,active_team=t where id=g;
  else
    update public.games set phase='round_end',current_player=null,
      turn_started_at=null,active_team=t,round_multiplier=1 where id=g;
  end if;
end;
$$;

-- Reacciones sincronizadas en TV. El jugador autenticado solo puede enviar una
-- reacción permitida durante una partida activa; la TV recibe el pulso por Realtime.
create or replace function public.send_reaction(g uuid, reaction text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare gm public.games; me public.players;
begin
  select * into gm from public.games where id=g for update;
  if not found or gm.status<>'playing' or gm.phase='finished' then return false; end if;
  select * into me from public.players where game_id=g and user_id=auth.uid();
  if not found then return false; end if;
  if reaction not in ('👏','😂','😱','🔥','📣') then raise exception 'Reacción inválida'; end if;
  if gm.noise_at is not null and gm.noise_at > clock_timestamp()-interval '450 milliseconds' then
    return false;
  end if;
  update public.games set crowd_pulse=coalesce(crowd_pulse,0)+1,
    crowd_kind=reaction,noise_at=clock_timestamp() where id=g;
  return true;
end;
$$;

grant execute on function public.save_question(uuid,text,text,jsonb) to authenticated;
grant execute on function public.set_round_multiplier(uuid,integer) to authenticated;
grant execute on function public.award(uuid,integer) to authenticated;
grant execute on function public.send_reaction(uuid,text) to authenticated;

commit;
