-- 100 Piñas Dijeron · Separar el enfado de las reacciones de audiencia.
-- Antes ambos botones compartían games.noise_at y podían bloquearse entre sí.
begin;

alter table public.games
  add column if not exists reaction_at timestamptz;

create or replace function public.send_reaction(g uuid, reaction text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  gm public.games;
  me public.players;
begin
  select * into gm from public.games where id=g for update;
  if not found or gm.status <> 'playing' or gm.phase = 'finished' then
    return false;
  end if;

  select * into me from public.players
  where game_id=g and user_id=auth.uid();
  if not found then return false; end if;

  if reaction not in ('👏','😂','😱','🔥','📣') then
    raise exception 'Reacción inválida';
  end if;

  -- Cooldown exclusivo para reacciones: no interfiere con el botón de molestar.
  if gm.reaction_at is not null
     and gm.reaction_at > clock_timestamp() - interval '250 milliseconds' then
    return false;
  end if;

  update public.games
  set crowd_pulse=coalesce(crowd_pulse,0)+1,
      crowd_kind=reaction,
      reaction_at=clock_timestamp()
  where id=g;

  return true;
end;
$$;

grant execute on function public.send_reaction(uuid,text) to authenticated;

commit;
