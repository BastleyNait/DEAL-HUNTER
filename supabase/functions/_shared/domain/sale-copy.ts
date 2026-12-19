import type { ListingAspect } from "./types.ts";
import { shortCpu } from "./listing-title.ts";
import { CONDITION_LINE, DELIVERY_LINE, DISCOUNT_NOTE, LEAD_LINE, QUALITY_LINE } from "./sale-terms.ts";

/**
 * Título y descripción de una laptop nueva, armados SOLO con lo que trae eBay.
 *
 * - Título: "Marca Modelo Pantalla" CPU Generación RAM Disco", sin adjetivos
 *   ni la basura del título de eBay ("*READ", "Win 11 Pro", "@2.6GHz").
 * - Descripción: texto plano, sin emojis. La lista sale de los item specifics;
 *   si eBay no trae un dato, esa línea no va. Nada se deduce ni se inventa.
 * - Hay dos versiones: la de la tienda (con la nota de descuento y el control
 *   de calidad) y la de Facebook (sin esas dos líneas).
 *
 * Si algo del título o de las notas de eBay huele a problema ("*READ", "for
 * parts", "missing"…), riskWarnings lo devuelve para mostrarlo en el modal.
 */

export interface SaleCopyInput {
  /** Título original de eBay. */
  title: string;
  aspects: ListingAspect[];
}

export interface SpecLine {
  label: string;
  value: string;
}

export interface RiskWarning {
  /** La palabra que se encontró ("READ", "missing"…). */
  term: string;
  /** El pedazo de texto donde aparece, para revisarlo. */
  excerpt: string;
}

// ---------- item specifics ----------

const EMPTY_VALUE = /^(?:n\/?a|none|unknown|does not apply|not applicable|-+|\.)$/i;

function aspect(aspects: ListingAspect[], ...names: RegExp[]): string | null {
  for (const name of names) {
    const found = aspects.find((a) => name.test(a.name.trim()) && a.value?.trim() && !EMPTY_VALUE.test(a.value.trim()));
    if (found) return found.value.replace(/\s+/g, " ").trim();
  }
  return null;
}

/** "16 GB" → "16GB"; "1 TB" → "1TB". */
function capacity(value: string | null): string | null {
  const m = /(\d+(?:\.\d+)?)\s?(tb|gb)\b/i.exec(value ?? "");
  return m ? `${m[1]}${m[2].toUpperCase()}` : null;
}

const INTEL_MODEL = /\b(i[3579])[\s-]?(\d{4,5}[a-z]{0,2}\d?)\b/i;
const RYZEN_MODEL = /\bryzen\s*([3579])\s*(pro\s*)?(\d{4}[a-z]{0,2})\b/i;

/** El procesador tal como lo declara eBay, con el modelo en formato estándar si lo trae. */
function processorValue(aspects: ListingAspect[]): string | null {
  const values = [aspect(aspects, /^processor model$/i), aspect(aspects, /^processor$/i)].filter((v): v is string => !!v);
  for (const v of values) {
    const intel = INTEL_MODEL.exec(v);
    if (intel) return `Intel Core ${intel[1].toLowerCase()}-${intel[2].toUpperCase()}`;
    const amd = RYZEN_MODEL.exec(v);
    if (amd) return `AMD Ryzen ${amd[1]}${amd[2] ? " PRO" : ""} ${amd[3].toUpperCase()}`;
  }
  return values[0] ?? null;
}

function diskValue(aspects: ListingAspect[]): string | null {
  const ssd = capacity(aspect(aspects, /^ssd capacity$/i));
  if (ssd) return `${ssd} SSD`;
  const size = capacity(aspect(aspects, /^hard drive capacity$/i));
  if (!size) return null;
  const type = aspect(aspects, /^storage type$/i) ?? "";
  if (/ssd|solid|nvme/i.test(type)) return `${size} SSD`;
  if (/hdd|hard disk/i.test(type)) return `${size} HDD`;
  if (/m\.?2/i.test(type)) return `${size} M.2`;
  return size;
}

/** Táctil solo si eBay lo dice explícitamente: Features con "Touchscreen" o Touchscreen: Yes. */
function isTouch(aspects: ListingAspect[]): boolean {
  const features = aspect(aspects, /^features$/i) ?? "";
  if (/non[\s-]?touch|no[\s-]touch/i.test(features)) return false;
  if (/\btouch\s?screen\b/i.test(features)) return true;
  return /^yes$/i.test(aspect(aspects, /^touch\s?screen$/i) ?? "");
}

function screenSize(aspects: ListingAspect[], title: string): string | null {
  const fromAspect = /(\d{2}(?:\.\d)?)/.exec(aspect(aspects, /^screen size$/i) ?? "")?.[1];
  const fromTitle = /\b(1[1-7](?:\.\d)?)\s?(?:"|”|''|in\b|inch|-inch|pulgadas)/i.exec(title)?.[1];
  return fromAspect ?? fromTitle ?? null;
}

function screenValue(aspects: ListingAspect[]): string | null {
  const size = /(\d{2}(?:\.\d)?)/.exec(aspect(aspects, /^screen size$/i) ?? "")?.[1];
  if (!size) return null;
  const resolution = /(\d{3,4})\s?x\s?(\d{3,4})/i.exec(aspect(aspects, /^(?:maximum |max\.? )?resolution$/i) ?? "");
  return [`${size}"`, resolution ? `${resolution[1]} x ${resolution[2]}` : null, isTouch(aspects) ? "táctil" : null]
    .filter(Boolean)
    .join(", ");
}

const NO_SYSTEM = /\bno\b|not included|without|none|sin sistema/i;

/** La lista de la descripción: solo lo que trae eBay, en este orden. */
export function specLines(aspects: ListingAspect[]): SpecLine[] {
  const system = aspect(aspects, /^operating system$/i);
  const lines: [string, string | null][] = [
    ["Procesador", processorValue(aspects)],
    ["RAM", capacity(aspect(aspects, /^ram size$/i, /^ram$/i))],
    ["Disco", diskValue(aspects)],
    ["Gráfica", aspect(aspects, /^gpu$/i)],
    ["Pantalla", screenValue(aspects)],
    ["Sistema", system && !NO_SYSTEM.test(system) ? system : null],
  ];
  return lines.filter((l): l is [string, string] => !!l[1]).map(([label, value]) => ({ label, value }));
}

// ---------- título ----------

const BRANDS: Record<string, string> = {
  lenovo: "Lenovo", thinkpad: "Lenovo", hp: "HP", "hewlett-packard": "HP", dell: "Dell", asus: "Asus", acer: "Acer",
  microsoft: "Microsoft", apple: "Apple", msi: "MSI", samsung: "Samsung", lg: "LG", dynabook: "Dynabook", toshiba: "Dynabook",
};

function brandOf(aspects: ListingAspect[], title: string): string | null {
  const declared = aspect(aspects, /^brand$/i);
  if (declared) return BRANDS[declared.toLowerCase()] ?? declared;
  const word = Object.keys(BRANDS).find((b) => new RegExp(`\\b${b}\\b`, "i").test(title));
  return word ? BRANDS[word] : null;
}

// Donde empieza lo que ya no es el modelo: specs, pantalla, Windows, "*READ", separadores.
const MODEL_END =
  /\b(?:i[3579](?:[\s-]?\d{3,5}[a-z0-9]{0,3})?\b|ryzen\s*\d|core\b|intel\b|amd\b|\d{1,3}\s?gb\b|\d\s?tb\b|win(?:dows)?\s?1[01]\b|1[1-7](?:\.\d)?\s?(?:"|”|''|in\b|inch|-inch)|fhd|uhd|qhd|touch|laptop\b|notebook\b)|@|\*|\||\s[-–—]\s|\(|,/i;

function cutModel(text: string): string {
  const m = MODEL_END.exec(text);
  return (m ? text.slice(0, m.index) : text).replace(/[-|,:\s]+$/, "").replace(/\s+/g, " ").trim();
}

function modelOf(aspects: ListingAspect[], title: string, brand: string | null): string | null {
  const stripBrand = (s: string) =>
    brand ? s.replace(new RegExp(`^(?:${brand}|hewlett[- ]packard)\\s+`, "i"), "").trim() : s.trim();
  let model = aspect(aspects, /^model$/i);
  if (model) {
    model = stripBrand(cutModel(model));
    const series = aspect(aspects, /^series$/i, /^product line$/i);
    if (series && !model.toLowerCase().includes(series.toLowerCase())) model = `${series} ${model}`;
  } else {
    model = stripBrand(cutModel(title));
  }
  return model.length >= 2 ? model : null;
}

/** "HP EliteBook 840 G8 14\" i5 11va 16GB 512GB SSD". */
export function saleTitle(input: SaleCopyInput, max = 100): string {
  const { aspects, title } = input;
  const brand = brandOf(aspects, title);
  const model = modelOf(aspects, title, brand);
  const size = screenSize(aspects, title);
  // Del título, solo el modelo del procesador: "T14 Gen 1" no es la generación.
  const cpu = shortCpu(processorValue(aspects) ?? INTEL_MODEL.exec(title)?.[0] ?? RYZEN_MODEL.exec(title)?.[0] ?? null);
  const ram = capacity(aspect(aspects, /^ram size$/i, /^ram$/i)) ?? capacity(/\b(\d{1,2})\s?gb\s*(?:of\s+)?(?:ram|ddr\d?|memory)\b/i.exec(title)?.[0] ?? null);
  const disk = diskValue(aspects) ?? capacity(/\b(\d{3,4}\s?gb|\d\s?tb)\s*(?:ssd|nvme|m\.?2)/i.exec(title)?.[1] ?? null);

  const parts = [brand, model, size ? `${size}"` : null, cpu, ram, disk];
  const full = parts.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  if (full.length <= max) return full;
  // Si no entra (modelos larguísimos), sale primero la pantalla.
  const shorter = [brand, model, cpu, ram, disk].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  return shorter.length <= max ? shorter : shorter.slice(0, max).replace(/\s+\S*$/, "");
}

// ---------- descripción ----------

/** La descripción para la ficha de la tienda (la que se guarda). */
export function storeDescription(aspects: ListingAspect[]): string {
  const specs = specLines(aspects).map((s) => `- ${s.label}: ${s.value}`);
  return [LEAD_LINE, DISCOUNT_NOTE, "", ...specs, ...(specs.length ? [""] : []), QUALITY_LINE, "", CONDITION_LINE, DELIVERY_LINE].join(
    "\n",
  );
}

const STORE_ONLY_LINE = /^(?:Si compras con descuento|Control de calidad REVOLT)/i;

/** ¿Es una descripción con el formato nuevo (empieza con "Incluye cargador · …")? */
export function isSaleCopy(text: string): boolean {
  return /^Incluye cargador ·/i.test(text.trimStart());
}

/**
 * La versión de Facebook de una descripción de la tienda: sin la nota de
 * descuento ni el control de calidad, y con las viñetas como "- " (la tienda
 * las devuelve como "• " al pasarlas a texto).
 */
export function facebookDescription(storeText: string): string {
  return storeText
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter((line) => !STORE_ONLY_LINE.test(line.trim()))
    .map((line) => line.replace(/^\s*•\s+/, "- "))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    // La tienda devuelve cada línea como párrafo: estado y entrega van juntas.
    .replace(/^(Estado: .*)\n\n(Entrega en .*)$/m, "$1\n$2")
    .trim();
}

// ---------- avisos ----------

const RISKS: { term: string; re: RegExp }[] = [
  // En mayúsculas, como lo usan los vendedores ("*READ*", "PLEASE READ"); "read" suelto es otra cosa.
  { term: "READ", re: /\bREAD\b/ },
  { term: "for parts", re: /\bfor\s+parts\b/i },
  { term: "cracked", re: /\bcrack(?:ed|s)?\b/i },
  { term: "damage", re: /\bdamag(?:e|ed|es)\b/i },
  { term: "missing", re: /\bmissing\b/i },
  {
    term: "no charger",
    re: /\bno\s+(?:ac\s+|power\s+)?(?:charger|adapter|power\s+cord)\b|\b(?:charger|adapter)\s+(?:is\s+)?not\s+included\b|\bwithout\s+(?:a\s+|the\s+)?(?:charger|adapter)\b/i,
  },
  { term: "locked", re: /\blocked\b/i },
  { term: "BIOS password", re: /\bbios\s+(?:password|pass(?:word)?|pw|lock(?:ed)?)\b/i },
];

function excerpt(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 50);
  const end = Math.min(text.length, index + length + 50);
  return `${start > 0 ? "…" : ""}${text.slice(start, end).replace(/\s+/g, " ").trim()}${end < text.length ? "…" : ""}`;
}

/** Frases de riesgo en el título o la descripción de eBay (una por término, la primera que aparece). */
export function riskWarnings(title: string, descriptionText: string): RiskWarning[] {
  const sources = [title, descriptionText].filter(Boolean);
  const out: RiskWarning[] = [];
  for (const { term, re } of RISKS) {
    for (const text of sources) {
      const m = re.exec(text);
      if (m) {
        out.push({ term, excerpt: excerpt(text, m.index, m[0].length) });
        break;
      }
    }
  }
  return out;
}
