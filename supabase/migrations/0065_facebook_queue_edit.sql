-- Cola de Facebook editable desde el dashboard.
-- facebook_custom: el aviso se editó a mano (título, texto, precio, fotos);
-- facebook-sync ya no lo pisa con lo de la tienda antes de publicar.
alter table public.publications
  add column if not exists facebook_custom boolean not null default false;

-- La vista pública suma el error (para verlo en la cola) y si fue editado.
create or replace view public.publications_public as
select item_id, store_slug, store_published_at, facebook_status, facebook_posted_at, title,
       facebook_error, facebook_custom
  from public.publications;
grant select on public.publications_public to anon, authenticated;
