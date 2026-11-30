-- Flyer como portada: la imagen final se sube a la tienda (R2) y queda como
-- primera foto del producto. Facebook la toma sola: el publicador relee las
-- fotos de la tienda antes de postear.
alter table public.flyers
  add column if not exists cover_url text,
  add column if not exists cover_product_id text,
  -- Las specs con las que se armó la portada: si cambian, la portada quedó vieja.
  add column if not exists cover_specs jsonb,
  add column if not exists cover_set_at timestamptz;

create index if not exists flyers_cover_product_idx on public.flyers (cover_product_id) where cover_url is not null;
