-- 100 Piñas Dijeron · nombres iniciales y edición por capitanes
-- Ejecutar una sola vez en Supabase SQL Editor.

begin;

-- Las partidas nuevas empiezan con nombres neutrales.
create or replace function public.create_game()
returns public.games
language plpgsql
security definer
set search_path = public
as $$
declare
  new_game public.games;
  new_code text;
begin
  loop
    new_code := lpad((floor(random()*1000000))::int::text, 6, '0');
    exit when not exists (select 1 from public.games where code = new_code);
  end loop;

  insert into public.games (code, admin_id)
  values (new_code, auth.uid())
  returning * into new_game;

  insert into public.teams (game_id, idx, name)
  values (new_game.id, 1, 'Equipo 1'), (new_game.id, 2, 'Equipo 2');

  return new_game;
end;
$$;

-- El administrador puede renombrar cualquier equipo.
-- Un jugador solo puede renombrar el equipo del que es capitán en la ronda actual.
create or replace function public.rename_team(g uuid, t integer, n text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  current_player public.players;
  current_round integer;
  clean_name text;
begin
  if t not in (1,2) then
    raise exception 'Equipo inválido';
  end if;

  clean_name := left(trim(coalesce(n, '')), 30);
  if clean_name = '' then
    raise exception 'Escribe un nombre para tu equipo';
  end if;

  if not public.is_admin(g) then
    select * into current_player
    from public.players
    where game_id = g and user_id = auth.uid();

    if not found or current_player.team_idx <> t then
      raise exception 'No perteneces a este equipo';
    end if;

    select round_no into current_round
    from public.games where id = g;

    if not exists (
      select 1
      from public.captains c
      where c.game_id = g
        and c.round_no = current_round
        and c.team_idx = t
        and c.player_id = current_player.id
    ) then
      raise exception 'Solo el capitán elegido puede cambiar el nombre del equipo';
    end if;
  end if;

  update public.teams
  set name = clean_name
  where game_id = g and idx = t;

  if not found then
    raise exception 'No se encontró el equipo';
  end if;
end;
$$;

grant execute on function public.create_game() to authenticated;
grant execute on function public.rename_team(uuid, integer, text) to authenticated;

commit;
