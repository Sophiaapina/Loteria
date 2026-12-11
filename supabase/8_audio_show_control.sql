-- 100 Piñas Dijeron · señales de audio del presentador a la pantalla de TV.
-- Migración aditiva: no modifica partidas, preguntas, respuestas ni puntuaciones.
begin;

alter table public.games
  add column if not exists sound_pulse bigint not null default 0,
  add column if not exists sound_kind text not null default 'start';

create or replace function public.broadcast_sound(g uuid, k text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin(g) then raise exception 'No autorizado'; end if;
  if k not in (
    'start','buzz','answer','strike','steal','victory','drum','noise',
    'fanfare','timer','timeup','captainIntro','teamIntro','duelIntro','roundEnd',
    'applause','laugh','suspense'
  ) then raise exception 'Efecto de sonido no permitido'; end if;

  update public.games
  set sound_pulse=coalesce(sound_pulse,0)+1, sound_kind=k
  where id=g and status <> 'finished';

  if not found then raise exception 'La partida no está activa'; end if;
  return true;
end;
$$;

grant execute on function public.broadcast_sound(uuid,text) to authenticated;
commit;
