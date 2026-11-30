-- Flyers de laptops: el dashboard pide uno (foto + specs), el recortador
-- local (repo DEAL-STUDIO, en tu PC) le quita el fondo a la foto y sube el
-- PNG, y la plantilla en la nube (DEAL-WEB /api/flyer) arma la imagen final
-- con las specs. El recorte es local porque el modelo (BiRefNet, ~1GB) no
-- entra en una función en la nube.

create table if not exists public.flyers (
  id           uuid primary key default gen_random_uuid(),
  -- Producto de revolt-laptops.com del que salió (null si se subió una foto suelta).
  product_id   text,
  source_url   text not null,
  specs        jsonb not null default '{}'::jsonb,
  status       text not null default 'queued'
                 check (status in ('queued', 'cutting', 'ready', 'failed')),
  cutout_url   text,
  -- Aviso del recortador si el recorte se ve dudoso (laptop cortada en el borde, muy chica...).
  cutout_note  text,
  error        text,
  attempts     int not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists flyers_status_created_idx on public.flyers (status, created_at);

drop trigger if exists flyers_set_updated_at on public.flyers;
create trigger flyers_set_updated_at
  before update on public.flyers
  for each row execute function public.publications_set_updated_at();

-- Sin policies: escriben la Edge Function (service role) y el recortador local
-- (service role de su .env).
alter table public.flyers enable row level security;

-- Latido del recortador: el dashboard muestra si está prendido.
create table if not exists public.studio_status (
  id            int primary key default 1 check (id = 1),
  last_seen_at  timestamptz,
  state         text not null default 'idle',
  device        text
);
alter table public.studio_status enable row level security;

create or replace view public.studio_status_public as
select last_seen_at, state from public.studio_status where id = 1;
grant select on public.studio_status_public to anon, authenticated;

-- Fotos originales subidas desde el dashboard y recortes (PNG). Públicos:
-- la plantilla en la nube los lee por URL.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('flyers', 'flyers', true, 20971520, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
