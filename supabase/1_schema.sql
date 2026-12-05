-- 100 Piñas Dijeron · Etapa 1: base de datos, seguridad y lógica del servidor
-- Requiere: Supabase Auth con "Anonymous sign-ins" activado
-- (jugadores y admin obtienen un auth.uid() sin registro).

create extension if not exists pgcrypto;

-- ============ TABLAS ============
create table questions (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid(),
  category text default 'General',
  text text not null,
  active boolean not null default true
);

create table answers (            -- PRIVADA: solo el dueño la lee
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references questions on delete cascade,
  text text not null,
  points int not null check (points >= 0),
  rank int not null
);

create table games (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  admin_id uuid not null default auth.uid(),
  status text not null default 'lobby',   -- lobby | playing | paused | finished
  phase text not null default 'lobby',    -- lobby | duel | play | steal | round_end | finished
  question_id uuid references questions,
  slot_count int not null default 0,
  round_no int not null default 0,
  active_team int,                        -- 1 | 2
  strikes int not null default 0,
  round_points int not null default 0,
  turn_index int not null default 0,
  current_player uuid,                    -- quién puede pulsar en turno normal
  duel_open boolean not null default false,
  target_score int not null default 500,
  winner_team int
);

create table teams (
  game_id uuid references games on delete cascade,
  idx int check (idx in (1,2)),
  name text not null,
  score int not null default 0,
  primary key (game_id, idx)
);

create table players (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references games on delete cascade,
  user_id uuid not null default auth.uid(),
  name text not null,
  team_idx int,
  turn_order int,
  connected boolean not null default true,
  unique (game_id, user_id)
);

create table revealed (           -- PÚBLICA: solo lo ya revelado
  game_id uuid references games on delete cascade,
  round_no int,
  answer_id uuid,
  rank int, text text, points int,
  primary key (game_id, round_no, answer_id)
);

create table buzzes (             -- el UNIQUE garantiza un solo ganador por duelo
  game_id uuid references games on delete cascade,
  round_no int,
  player_id uuid references players,
  at timestamptz not null default clock_timestamp(),
  primary key (game_id, round_no)
);

-- ============ SEGURIDAD (RLS) ============
alter table questions enable row level security;
alter table answers   enable row level security;
alter table games     enable row level security;
alter table teams     enable row level security;
alter table players   enable row level security;
alter table revealed  enable row level security;
alter table buzzes    enable row level security;

create policy q_owner on questions for all using (owner = auth.uid()) with check (owner = auth.uid());
create policy a_owner on answers for all
  using (exists (select 1 from questions q where q.id = question_id and q.owner = auth.uid()))
  with check (exists (select 1 from questions q where q.id = question_id and q.owner = auth.uid()));

-- Lectura abierta para el estado público; TODA escritura pasa por funciones (security definer)
create policy g_read on games    for select using (true);
create policy t_read on teams    for select using (true);
create policy p_read on players  for select using (true);
create policy r_read on revealed for select using (true);
create policy b_read on buzzes   for select using (true);

-- Realtime
alter publication supabase_realtime add table games, teams, players, revealed, buzzes;

-- ============ FUNCIONES DEL SERVIDOR ============
create or replace function is_admin(g uuid) returns boolean
language sql stable security definer as
$$ select exists (select 1 from games where id = g and admin_id = auth.uid()) $$;

create or replace function create_game() returns games
language plpgsql security definer as $$
declare g games; c text;
begin
  loop
    c := lpad((floor(random()*1000000))::int::text, 6, '0');
    exit when not exists (select 1 from games where code = c);
  end loop;
  insert into games (code, admin_id) values (c, auth.uid()) returning * into g;
  insert into teams (game_id, idx, name) values (g.id,1,'Las Piñas'), (g.id,2,'Los Cocos');
  return g;
end $$;

create or replace function join_game(p_code text, p_name text) returns players
language plpgsql security definer as $$
declare g games; p players;
begin
  select * into g from games where code = p_code;
  if not found then raise exception 'Código inválido'; end if;
  insert into players (game_id, name) values (g.id, left(trim(p_name), 30))
  on conflict (game_id, user_id) do update set name = excluded.name, connected = true
  returning * into p;                 -- reconexión: mismo auth.uid() = mismo jugador
  return p;
end $$;

-- Reparto aleatorio y balanceado (diferencia máxima de 1)
create or replace function start_game(g uuid) returns void
language plpgsql security definer as $$
begin
  if not is_admin(g) then raise exception 'No autorizado'; end if;
  with shuffled as (
    select id, row_number() over (order by random()) as rn from players where game_id = g
  )
  update players p set team_idx = 1 + (s.rn % 2)::int,
                       turn_order = ((s.rn - 1) / 2)::int
  from shuffled s where p.id = s.id;
  update games set status = 'playing' where id = g;
end $$;

-- Timbre: solo uno puede ganar; en turno normal solo el jugador habilitado
create or replace function buzz(g uuid) returns boolean
language plpgsql security definer as $$
declare gm games; me players;
begin
  select * into gm from games where id = g;
  select * into me from players where game_id = g and user_id = auth.uid();
  if me.id is null or gm.status <> 'playing' then return false; end if;
  if gm.phase = 'duel' and gm.duel_open then
    insert into buzzes (game_id, round_no, player_id) values (g, gm.round_no, me.id)
    on conflict do nothing;
    if found then update games set duel_open = false where id = g; return true; end if;
    return false;
  elsif gm.phase in ('play','steal') and gm.current_player = me.id then
    insert into buzzes (game_id, round_no, player_id) values (g, gm.round_no * 1000 + gm.turn_index, me.id)
    on conflict do nothing;
    return found;
  end if;
  return false;
end $$;

grant execute on function create_game(), join_game(text,text), start_game(uuid), buzz(uuid) to authenticated;
