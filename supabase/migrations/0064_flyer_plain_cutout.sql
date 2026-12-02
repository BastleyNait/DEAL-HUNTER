-- Fondo de REVOLT en la pantalla: el recortador le pega el fondo de REVOLT a
-- la pantalla de la laptop (cutout_url) y guarda también el recorte tal cual
-- (cutout_plain_url). En el panel se elige con una casilla (specs.plainScreen).
-- Null si no se encontró la pantalla: entonces cutout_url es el único recorte.
alter table public.flyers add column if not exists cutout_plain_url text;
