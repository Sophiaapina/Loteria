-- 100 Piñas Dijeron · Reacciones compactas con nombre del participante.
begin;

create table if not exists public.game_reactions (
  id bigint generated always as identity primary key,
  game_id uuid not null references public.games(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  player_name text not null,
  reaction text not null check (reaction in ('👏','😂','😱','🔥','📣')),
  created_at timestamptz not null default now()
);

create index if not exists game_reactions_game_created_idx
  on public.game_reactions(game_id, created_at desc);

alter table public.game_reactions enable row level security;

drop policy if exists "Read game reactions" on public.game_reactions;
create policy "Read game reactions"
  on public.game_reactions for select
  to authenticated
  using (true);

create or replace function public.send_reaction(g uuid, reaction text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  gm public.games;
  pl public.players;
begin
  if reaction not in ('👏','😂','😱','🔥','📣') then
    raise exception 'Reacción inválida';
  end if;

  select * into gm from public.games where id=g;
  if not found or gm.status<>'playing' then
    return false;
  end if;

  select * into pl
  from public.players
  where game_id=g and user_id=auth.uid()
  limit 1;

  if not found then
    return false;
  end if;

  insert into public.game_reactions(game_id,player_id,player_name,reaction)
  values(g,pl.id,pl.name,reaction);

  update public.games
  set crowd_pulse=coalesce(crowd_pulse,0)+1,
      crowd_kind=reaction
  where id=g;

  delete from public.game_reactions
  where game_id=g
    and id not in (
      select id from public.game_reactions
      where game_id=g
      order by created_at desc
      limit 30
    );

  return true;
end;
$$;

grant execute on function public.send_reaction(uuid,text) to authenticated;
grant select on public.game_reactions to authenticated;

commit;
