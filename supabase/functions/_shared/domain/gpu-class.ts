/**
 * Clase de la gráfica por cuánto valor agrega: 1 entrada (P620, T500), 2 media
 * (T1000, T1200, P2000), 3 alta (RTX A2000, RTX 3000), 4 tope (RTX A3000+,
 * RTX 4000/5000). Cuánto suma cada una en soles: domain/resale-estimate.ts.
 */
export type GpuClass = 1 | 2 | 3 | 4;

const CLASS_RES: [GpuClass, RegExp][] = [
  [4, /rtx a[3-5]\d{3}|rtx [45]000|rtx (?:2070|2080|3070|3080|40[6-9]0)|p[45]200/i],
  [3, /rtx a2000|rtx 2000 ada|rtx 3000|t2000|p3200|rtx (?:2060|3060|4050)|gtx 10[78]0/i],
  [2, /t1000|t1200|p1000|p2000|rtx a1000|rtx (?:500|1000) ada|\ba500|gtx 1660|rtx (?:3050|2050)|gtx 1060|gtx 1650 ti/i],
];

/** Clase de la gráfica por su nombre guardado. "Según el modelo" (no se sabe cuál) va como entrada. */
export function gpuClass(label: string | null): GpuClass {
  if (!label) return 1;
  for (const [c, re] of CLASS_RES) if (re.test(label)) return c;
  return 1;
}
