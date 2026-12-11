-- 100 Piñas Dijeron · Selfies de participantes
-- Crea almacenamiento público de imágenes y vincula la foto al jugador.
begin;

alter table public.players
  add column if not exists avatar_url text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('player-avatars', 'player-avatars', true, 8388608, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
set public = true,
    file_size_limit = 8388608,
    allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists "Player avatars are publicly readable" on storage.objects;
create policy "Player avatars are publicly readable"
on storage.objects for select
using (bucket_id = 'player-avatars');

drop policy if exists "Players upload their own avatar" on storage.objects;
create policy "Players upload their own avatar"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'player-avatars'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Players update their own avatar" on storage.objects;
create policy "Players update their own avatar"
on storage.objects for update to authenticated
using (
  bucket_id = 'player-avatars'
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id = 'player-avatars'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Players delete their own avatar" on storage.objects;
create policy "Players delete their own avatar"
on storage.objects for delete to authenticated
using (
  bucket_id = 'player-avatars'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create or replace function public.set_player_avatar(g uuid, p_url text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_url is null or length(p_url) > 2048
     or p_url not like '%/storage/v1/object/public/player-avatars/%'
     or p_url not like ('%/player-avatars/' || auth.uid()::text || '/%') then
    raise exception 'Imagen de perfil no válida';
  end if;

  update public.players
  set avatar_url = p_url
  where game_id = g
    and user_id = auth.uid();

  if not found then
    raise exception 'No se encontró tu participante en esta partida';
  end if;
  return true;
end;
$$;

grant execute on function public.set_player_avatar(uuid, text) to authenticated;

commit;
