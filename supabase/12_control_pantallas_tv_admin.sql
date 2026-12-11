-- 100 Piñas Dijeron · Permitir al administrador controlar todas las pantallas de TV.
-- No modifica fases, respuestas, turnos ni puntuaciones.
begin;

create or replace function public.set_tv_screen(g uuid, s text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  gm public.games;
  captain_total integer;
begin
  if not public.is_admin(g) then
    raise exception 'No autorizado';
  end if;

  if s not in ('waiting','rules','vote','captains','question','game') then
    raise exception 'Pantalla inválida';
  end if;

  select * into gm from public.games where id=g;
  if not found then
    raise exception 'Partida inexistente';
  end if;

  if s='waiting' and gm.status<>'lobby' then
    raise exception 'El QR de sala de espera solo se muestra antes de iniciar';
  end if;

  if s='rules' and gm.status<>'lobby' then
    raise exception 'Las reglas solo se muestran antes de iniciar el concurso';
  end if;

  if s='question' and gm.question_id is null then
    raise exception 'Primero selecciona una pregunta';
  end if;

  if s='vote' then
    select count(*) into captain_total
    from public.captains
    where game_id=g and round_no=0;
    if gm.phase<>'captain_vote' or captain_total>0 then
      raise exception 'La votación ya terminó o no está disponible';
    end if;
  end if;

  if s='captains' then
    select count(*) into captain_total
    from public.captains
    where game_id=g and round_no=0 and team_idx in (1,2);
    if gm.phase<>'captain_vote' or captain_total<>2 then
      raise exception 'Primero deben terminar la votación ambos equipos';
    end if;
  end if;

  if s='game' and gm.phase in ('lobby','question','captain_vote') then
    raise exception 'El concurso todavía no está en duelo o en turno';
  end if;

  update public.games set tv_screen=s where id=g;
end;
$$;

grant execute on function public.set_tv_screen(uuid,text) to authenticated;

commit;
