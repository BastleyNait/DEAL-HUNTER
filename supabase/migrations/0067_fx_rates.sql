-- Dólar del día en soles (SUNAT, venta). Lo refresca hunt-deals cada 12 horas;
-- el puntaje, Telegram y el dashboard calculan la ganancia con este valor.
create table if not exists public.fx_rates (
  pair text primary key,
  rate numeric not null check (rate between 2.5 and 6),
  source text not null,
  checked_at timestamptz not null default now()
);

alter table public.fx_rates enable row level security;

drop policy if exists "fx_rates lectura publica" on public.fx_rates;
create policy "fx_rates lectura publica" on public.fx_rates for select to anon, authenticated using (true);
grant select on public.fx_rates to anon, authenticated;

-- Valor de arranque, marcado como vencido para que la próxima corrida lo refresque.
insert into public.fx_rates (pair, rate, source, checked_at)
values ('USDPEN', 3.471, 'SUNAT', '2026-12-12 00:00+00')
on conflict (pair) do nothing;
