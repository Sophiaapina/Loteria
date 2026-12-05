-- Etapa 2: reglas del concurso (todo validado en el servidor, solo el admin)
alter table games add column if not exists question_text text;

create or replace function start_round(g uuid, q uuid) returns void language plpgsql security definer as $$
begin
  if not is_admin(g) then raise exception 'No autorizado'; end if;
  update games set round_no=round_no+1, question_id=q,
    question_text=(select text from questions where id=q and owner=auth.uid()),
    slot_count=(select count(*) from answers where question_id=q),
    phase='duel', duel_open=true, strikes=0, round_points=0, active_team=null,
    current_player=null, status='playing' where id=g;
end $$;

create or replace function set_turn(g uuid, t int) returns void language plpgsql security definer as $$
begin
  if not is_admin(g) then raise exception 'No autorizado'; end if;
  update games set phase='play', active_team=t, turn_index=0, strikes=0, duel_open=false,
    current_player=(select id from players where game_id=g and team_idx=t order by turn_order limit 1) where id=g;
end $$;

create or replace function advance(g uuid) returns void language plpgsql security definer as $$
declare gm games; cnt int; nid uuid;
begin
  select * into gm from games where id=g;
  select count(*) into cnt from players where game_id=g and team_idx=gm.active_team;
  select id into nid from players where game_id=g and team_idx=gm.active_team
    order by turn_order offset ((gm.turn_index+1) % greatest(cnt,1)) limit 1;
  update games set turn_index=turn_index+1, current_player=nid where id=g;
end $$;

create or replace function award(g uuid, t int) returns void language plpgsql security definer as $$
begin
  update teams set score=score+(select round_points from games where id=g) where game_id=g and idx=t;
  update games set phase='round_end', current_player=null, active_team=t where id=g;
  update games set phase='finished', status='finished', winner_team=t
    where id=g and (select score from teams where game_id=g and idx=t) >= target_score;
end $$;

-- a = id de respuesta correcta; null = incorrecta
create or replace function mark(g uuid, a uuid) returns void language plpgsql security definer as $$
declare gm games; ans answers; other int;
begin
  if not is_admin(g) then raise exception 'No autorizado'; end if;
  select * into gm from games where id=g for update;
  if gm.phase not in ('play','steal') then return; end if;
  other := 3 - gm.active_team;
  if a is not null then
    select * into ans from answers where id=a and question_id=gm.question_id;
    if not found then raise exception 'Respuesta inválida'; end if;
    insert into revealed values (g,gm.round_no,ans.id,ans.rank,ans.text,ans.points) on conflict do nothing;
    if not found then return; end if;   -- ya revelada
    update games set round_points=round_points+ans.points where id=g;
    if gm.phase='steal' then perform award(g,other);
    elsif (select count(*) from revealed where game_id=g and round_no=gm.round_no) >= gm.slot_count
      then perform award(g,gm.active_team);
    else perform advance(g); end if;
  elsif gm.phase='steal' then perform award(g,gm.active_team);  -- robo fallido
  else
    update games set strikes=strikes+1 where id=g;
    if gm.strikes+1 >= 3 then
      update games set phase='steal', current_player=(select id from players
        where game_id=g and team_idx=other order by turn_order limit 1) where id=g;
    else perform advance(g); end if;
  end if;
end $$;

create or replace function adjust_score(g uuid, t int, d int) returns void language plpgsql security definer as $$
begin if not is_admin(g) then raise exception 'No autorizado'; end if;
  update teams set score=greatest(score+d,0) where game_id=g and idx=t; end $$;
create or replace function set_team(p uuid, t int) returns void language plpgsql security definer as $$
begin if not is_admin((select game_id from players where id=p)) then raise exception 'No autorizado'; end if;
  update players set team_idx=t where id=p; end $$;
create or replace function rename_team(g uuid, t int, n text) returns void language plpgsql security definer as $$
begin if not is_admin(g) then raise exception 'No autorizado'; end if;
  update teams set name=n where game_id=g and idx=t; end $$;
create or replace function set_status(g uuid, s text) returns void language plpgsql security definer as $$
begin if not is_admin(g) then raise exception 'No autorizado'; end if;
  update games set status=s where id=g; end $$;
grant execute on all functions in schema public to authenticated;
revoke execute on function advance(uuid), award(uuid,int) from authenticated;
