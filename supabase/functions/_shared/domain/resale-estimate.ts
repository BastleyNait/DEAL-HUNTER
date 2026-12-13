import type { ListingDetail } from "./types.ts";
import { gpuClass } from "./gpu-class.ts";
import { gpuLabel, gpuOf } from "./gpu-priority.ts";
import { vramOfLabel } from "./dedicated-gpu.ts";
import { extractStorageGb, findCosmeticNote, mentionsNoStorage, titleDeclaresIncomplete, titleDeclaresNoBattery } from "./hardware-signals.ts";
import { readSpecs } from "./listing-specs.ts";
import { findDeclaredDefects } from "./declared-defects.ts";
import { isWorkstationTitle } from "./workstation-models.ts";

/**
 * A cuánto se vendería (en soles) y cuánto deja: es la base del puntaje.
 *
 * Calibrado con ventas reales del dueño (dic 2026), costo en eBay entre
 * paréntesis: T14s Gen 1 S/ 1450 ($199), T14 Gen 2i S/ 1500 ($193), ThinkBook
 * i5 11.ª S/ 1350 ($187), P15s Gen 2 T500 S/ 1890 ($199), X1 Yoga Gen 5
 * S/ 1600 ($199), L15 Gen 2 i7 S/ 1400 ($193), E14 Gen 3 R5 S/ 1400 ($199), y
 * la ZBook Fury 15 G7 con RTX 3000 ($480), que deja S/ 1700 como mínimo.
 * Además, 16 ofertas tasadas por el dueño el 12 dic 2026: ZBook Firefly G8 sin
 * gráfica S/ 1400 (256GB, 1350), Precision 3560 con 1TB S/ 1500, Latitude 7320
 * con 256GB S/ 1350, Latitude 7410 con 32GB S/ 1400, X1 Carbon 7 con 256GB S/ 1450, y una
 * X13 Yoga con cámara y USB-C malos, S/ 1000 como mucho.
 * Los precios de la tienda que salieron de la fórmula vieja (costo × margen) no
 * se usaron: enseñarían que pagar más caro deja más.
 *
 * Es una estimación: lo que no tiene ninguna venta propia (gráficas de clase 2
 * y 4) está puesto a criterio. Al vender algo nuevo,
 * se corrige acá.
 */

/** Venta en soles con i5 11.ª / i7 10.ª, 16GB y 512GB, sin gráfica. La primera que matchea manda. */
const LINE_BASE_PEN: [RegExp, number][] = [
  [/\bthink\s*pad\s*x1\b|\bx1\s*(?:carbon|yoga|nano|extreme|titanium|tablet)\b|\byoga\s*x1\b/i, 1600],
  [/\bthink\s*pad\s*p\d|\bp1[4-7][sv]?\s*(?:gen|g)\s*\d|\bp1[4-7][sv]\b|\bp1\s*(?:gen|g)\s*\d|\b(?:lenovo|thinkpad)\b.*\bp[57][0-3]s?\b|\bzbook\b/i, 1550],
  [/\bprecision\b/i, 1500],
  [/\bthink\s*pad\s*[tx]\d|\b(?:lenovo|thinkpad)\b.*\b(?:t1[46]s?|t15[gp]?|t4[89]0s?|t590|x13|x1[234]|x[23]\d0)\b/i, 1490],
  [/port[eé]g[eé]|\bx30[lw]\b/i, 1480],
  [/\bthink\s*pad\s*e\d|\b(?:lenovo|thinkpad)\b.*\be1[456]\b/i, 1460],
  [/\bthink\s*pad\b/i, 1370],
  [/\bthink\s*book\b/i, 1350],
  [/\belitebook\b|\bdragonfly\b/i, 1400],
  [/\bxps\b|\blatitude[\s-]*(?:\d{1,2}(?:\.\d)?\s*(?:"|”|in(?:ch)?|-inch)?\s*)?e?[79]\d{3}\b/i, 1400],
  [/\bdynabook\b|\btecra\b/i, 1350],
  [/\bprobook\b|\bsurface\b/i, 1300],
  [/\blatitude\b/i, 1280],
];
/** ZBook o Precision sin gráfica de 4GB: se vende como una ejecutiva más. */
const WORKSTATION_NO_GPU_BASE_PEN = 1400;
const HP_DELL_WORKSTATION_RE = /\bzbook\b|\bprecision\b/i;
const X1_RE = /\bx1\b/i;
/**
 * Regla del dueño: con 256GB no se pasa de S/ 1400, salvo una CPU mejor que i5
 * 11.ª e i7 10.ª. La X1 llega a S/ 1450. Las que traen gráfica tienen su propio
 * precio.
 */
const SMALL_DISK_MAX_PEN = 1400;
const SMALL_DISK_X1_MAX_PEN = 1450;
const BASIC_CPU_MAX_PEN = 40;
const OTHER_BASE_PEN = 1250;
const CHROMEBOOK_PEN = 600;

/** Lo que suma o resta la CPU. Etiquetas de cpuPatterns. */
const CPU_PEN: Record<string, number> = {
  "Intel Core Ultra 9": 400,
  "Intel Core Ultra 7": 400,
  "AMD Ryzen AI": 400,
  "Intel i7 14th gen": 320,
  "Intel i7 13th gen": 300,
  "AMD Ryzen 7 8000": 320,
  "Intel Core Ultra 5": 280,
  "Intel i9 13th gen": 350,
  "Intel i9 12th gen": 280,
  "Intel i9 11th gen": 150,
  "Intel i9 10th gen": 80,
  "Intel i5 14th gen": 220,
  "Intel i5 13th gen": 200,
  "AMD Ryzen 5 8000": 220,
  "Intel i7 12th gen": 200,
  "AMD Ryzen 7 7000": 180,
  "AMD Ryzen 7 6000": 180,
  "Intel i5 12th gen": 120,
  "AMD Ryzen 5 7000": 120,
  "AMD Ryzen 5 6000": 120,
  "AMD Ryzen 7 5000": 100,
  "Intel i7 11th gen": 80,
  "AMD Ryzen 7 4000": 40,
  "Intel i7 10th gen": 0,
  "Intel i5 11th gen": 0,
  "AMD Ryzen 5 5000": 0,
  "Intel i9 9th gen": 0,
  "Intel i7 9th gen": -80,
  "Intel i9 8th gen": -80,
};

/** Gráfica profesional por clase (gpu-class.ts). Clase 1 con 4GB = P620/T500: P15s y P15v reales. */
const PRO_GPU_PEN = { 1: 360, 2: 800, 3: 1830, 4: 2300 } as const;
/** T2000 (4GB): misma clase que la RTX 3000 por precio en eBay, pero no se vende como una de 6GB con RTX. */
const T2000_PEN = 950;
const ENTRY_2GB_PEN = 100;
/** Una gamer, o una Surface Book con RTX, no tiene la reventa de una estación de trabajo. */
const NOT_WORKSTATION_FACTOR = 0.6;

/** Batería declarada muerta o para cambiar: repuesto más la molestia. */
export const BAD_BATTERY_PEN = 180;
/** Con dos fallas que se notan, S/ 1000 "y sufriendo"; las caras, 60% de su precio. */
const SEVERAL_DEFECTS_MAX_PEN = 1000;
const SEVERAL_DEFECTS_FACTOR = 0.6;
const NOTICEABLE_DEFECT_PEN = 300;
/** Grieta o golpe declarado en la carcasa. */
const CASE_DAMAGE_PEN = 50;
/** Viene sin disco: un SSD de 512GB. */
const MISSING_SSD_PEN = 200;

// "Battery may need to be replaced" es plantilla de vendedor (45 de 3.000
// avisos): no cuenta. "Failed testing and will need to be replaced" sí.
const BAD_BATTERY_RE =
  /\bbatter(?:y|ies)\b(?:(?!\b(?:may|might|if|or|not guaranteed|untested|good)\b)[^.!?\n]){0,60}?\b(?:fail(?:ed|s)|poor|dead|depleted|is bad|bad\b(?! or)|(?:does\s*n[o']t|doesn'?t|won'?t|will not|not)\s+(?:hold|charg)\w*|(?:will|would)\s+need\s+(?:to\s+be\s+)?replac\w+|needs?\s+(?:to\s+be\s+)?replac\w+)|\bneeds?\s+(?:a\s+)?(?:new|replacement)\s+battery\b|\bbattery\s+(?:health|capacity)\s*:?\s*(?:<|under|below|less than)\s*\d{1,2}\s*%/i;

/** true si el vendedor afirma que la batería está mala (no un "podría"). */
export function declaresBadBattery(text: string): boolean {
  return BAD_BATTERY_RE.test(text);
}

export interface ResaleCosts {
  freightUsd: number;
  usdToPen: number;
}

export interface ResaleValue {
  /** Venta estimada, con el arreglo de batería ya descontado. */
  salePen: number;
  /** Venta menos (precio + flete) × tipo de cambio. null sin precio. */
  profitPen: number | null;
}

function gpuPen(label: string | null, title: string): number {
  if (!label) return 0;
  const vram = vramOfLabel(label);
  // Sin saber cuál es (o de 2GB) no se cuenta como una de 4GB.
  if (vram == null || vram < 4) return ENTRY_2GB_PEN;
  if (/t2000/i.test(label)) return T2000_PEN;
  const value = PRO_GPU_PEN[gpuClass(label)];
  // "GeForce RTX 3000/4000/5000" es una Quadro mal nombrada por el título.
  const gamer = /geforce|\brx\b/i.test(label) && !/rtx [345]000\b/i.test(label);
  return gamer || !isWorkstationTitle(title) ? Math.round(value * NOT_WORKSTATION_FACTOR) : value;
}

/** Ofertas con el precio de venta fijado por el dueño: manda sobre la estimación. */
const OWNER_PRICE_PEN = new Map<string, number>([
  // P14s Gen 1 R7, 40GB y 1TB: S/ 1830 aun con un USB-C que no carga.
  ["v1|336881599511|0", 1830],
]);

export function estimateSalePen(listing: ListingDetail, cpuLabel: string | null): number {
  const ownerPrice = OWNER_PRICE_PEN.get(listing.id);
  if (ownerPrice != null) return ownerPrice;
  const title = listing.title;
  const specs = readSpecs(listing);
  if (/chrome\s*(?:book|os)\b/i.test(title)) return CHROMEBOOK_PEN;
  const gpu = gpuLabel(gpuOf(listing));
  const hasRealGpu = (vramOfLabel(gpu) ?? 0) >= 4;
  const cpuPen = CPU_PEN[cpuLabel ?? ""] ?? 0;
  let pen =
    HP_DELL_WORKSTATION_RE.test(title) && !hasRealGpu
      ? WORKSTATION_NO_GPU_BASE_PEN
      : LINE_BASE_PEN.find(([re]) => re.test(title))?.[1] ?? OTHER_BASE_PEN;
  pen += cpuPen + gpuPen(gpu, title);
  // 32GB solo se paga en una estación de trabajo: la T14s Gen 1 con 32GB se
  // vendió a S/ 1450 y una Latitude 7410 con 32GB vale S/ 1400.
  if (specs.ramGb >= 32) pen += isWorkstationTitle(title) ? 120 : 0;
  else if (specs.ramGb > 0 && specs.ramGb < 16) pen -= 200;
  const text = `${title} ${listing.descriptionText}`;
  if (mentionsNoStorage(text) && extractStorageGb(text) === 0) pen -= MISSING_SSD_PEN;
  else if (specs.storageGb >= 1000) pen += 120;
  else if (specs.storageGb > 0 && specs.storageGb < 480) pen -= 50;
  // Convertible (L13 Yoga a S/ 1450); la X1 Yoga ya tiene su precio.
  if (/\byoga\b|x360|2[\s-]?in[\s-]?1/i.test(title) && !/\bx1\b/i.test(title)) pen += 80;
  const smallDisk = specs.storageGb > 0 && specs.storageGb < 480;
  if (smallDisk && cpuPen <= BASIC_CPU_MAX_PEN && !gpu) {
    pen = Math.min(pen, X1_RE.test(title) ? SMALL_DISK_X1_MAX_PEN : SMALL_DISK_MAX_PEN);
  }
  if (/acceptable/i.test(listing.condition ?? "")) pen -= 200;
  if (findCosmeticNote(title, listing.descriptionText)) pen -= CASE_DAMAGE_PEN;
  if (declaresBadBattery(specs.text) || titleDeclaresNoBattery(title)) pen -= BAD_BATTERY_PEN;
  const defects = findDeclaredDefects(`${title}. ${listing.descriptionText}`);
  if (defects.length === 0) return pen;
  const discounted = pen - Math.max(...defects.map((d) => d.discountPen));
  const severalFail = defects.filter((d) => d.discountPen >= NOTICEABLE_DEFECT_PEN).length > 1;
  if (!severalFail) return Math.max(0, discounted);
  return Math.min(discounted, Math.max(SEVERAL_DEFECTS_MAX_PEN, Math.round((pen * SEVERAL_DEFECTS_FACTOR) / 10) * 10));
}

/**
 * ¿Se sabe qué es y está completo? Sin RAM o sin disco confirmados (y sin que
 * diga que viene sin disco) puede ser un cargador o una placa que nombra la
 * CPU: a $49 "dejaría" S/ 1.100 y encabezaba la lista.
 */
export function isResaleCredible(listing: ListingDetail): boolean {
  const specs = readSpecs(listing);
  return specs.ramGb > 0 && (specs.storageGb > 0 || mentionsNoStorage(specs.text)) && !titleDeclaresIncomplete(listing.title);
}

export function profitOf(salePen: number, priceUsd: number | null, costs: ResaleCosts): number | null {
  return priceUsd == null ? null : Math.round(salePen - (priceUsd + costs.freightUsd) * costs.usdToPen);
}

/**
 * En una subasta el precio es la puja del momento: con $10 cualquiera dejaría
 * S/ 1.400. Para el puntaje se supone que cierra dejando este % de la venta
 * (lo que dejan las compras reales), salvo que la puja ya lo haya pasado.
 */
export const AUCTION_ASSUMED_MARGIN = 0.42;

/** Ganancia en soles → puntaje, en línea recta entre puntos. */
export const PROFIT_SCORE_POINTS: [number, number][] = [
  [0, 10],
  [300, 48],
  [400, 60],
  [500, 71],
  [600, 77],
  [700, 82],
  [850, 88],
  [1000, 95],
  [1700, 100],
];

export function profitScore(profitPen: number): number {
  const pts = PROFIT_SCORE_POINTS;
  if (profitPen <= pts[0][0]) return Math.max(0, pts[0][1] + profitPen / 30);
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    if (profitPen <= x1) return y0 + ((y1 - y0) * (profitPen - x0)) / (x1 - x0);
  }
  return 100;
}
