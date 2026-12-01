-- Interruptor "Varias ciudades" del dashboard. Apagado (por defecto) el
-- publicador de Facebook publica cada laptop solo en la ciudad principal
-- (Arequipa); encendido, también en las demás de FB_LOCATIONS, cada una con
-- una versión un poco distinta del aviso (Facebook bloquea los repetidos).
alter table public.publisher_status
  add column if not exists multi_location boolean not null default false;

-- Columna nueva al final: create or replace view solo permite agregar.
create or replace view public.publisher_status_public as
select last_seen, state, current_title, auto_publish, multi_location
  from public.publisher_status;

grant select on public.publisher_status_public to anon, authenticated;
