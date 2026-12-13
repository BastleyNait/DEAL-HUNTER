import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

/** Solo si no hay ni fuente ni valor guardado. */
export const FALLBACK_USD_TO_PEN = 3.47;

const MAX_AGE_MS = 12 * 60 * 60 * 1000;
const TIMEOUT_MS = 4000;

/**
 * Fuentes gratis y sin clave, en orden. SUNAT es un archivo de 24 bytes:
 * "12/12/2026|3.466|3.471|" (fecha, compra, venta). Se usa la venta, que es a
 * lo que se compran los dólares.
 */
const SOURCES: { name: string; url: string; parse: (body: string) => number }[] = [
  {
    name: "SUNAT",
    url: "https://www.sunat.gob.pe/a/txt/tipoCambio.txt",
    parse: (body) => Number(body.trim().split("|")[2]),
  },
  {
    name: "open.er-api.com",
    url: "https://open.er-api.com/v6/latest/USD",
    parse: (body) => Number(JSON.parse(body).rates?.PEN),
  },
];

/** Un número fuera de este rango es un error de la fuente, no el dólar. */
const isPlausible = (rate: number) => rate >= 2.5 && rate <= 6;

async function fetchRate(): Promise<{ rate: number; source: string } | null> {
  for (const source of SOURCES) {
    try {
      const res = await fetch(source.url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const rate = source.parse(await res.text());
      if (!isPlausible(rate)) throw new Error(`valor raro: ${rate}`);
      return { rate, source: source.name };
    } catch (err) {
      console.warn(`Dólar: ${source.name} no respondió bien:`, err);
    }
  }
  return null;
}

/**
 * Dólar del día en soles. Lee el guardado en fx_rates y solo sale a buscarlo si
 * tiene más de 12 horas. Nunca lanza: sin fuente se sigue con el último
 * conocido, la búsqueda de ofertas no se cae por esto.
 */
export async function currentUsdToPen(supabase: SupabaseClient): Promise<number> {
  const { data } = await supabase.from("fx_rates").select("rate, checked_at").eq("pair", "USDPEN").maybeSingle();
  const stored = data ? Number(data.rate) : null;
  if (stored && Date.now() - new Date(data!.checked_at).getTime() < MAX_AGE_MS) return stored;

  const fresh = await fetchRate();
  if (!fresh) return stored ?? FALLBACK_USD_TO_PEN;

  const { error } = await supabase
    .from("fx_rates")
    .upsert({ pair: "USDPEN", rate: fresh.rate, source: fresh.source, checked_at: new Date().toISOString() });
  if (error) console.warn("Dólar: no se pudo guardar:", error.message);
  return fresh.rate;
}
