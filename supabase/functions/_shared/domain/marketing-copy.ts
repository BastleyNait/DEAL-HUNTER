import type { ListingAspect, ModelTierConfig } from "./types.ts";
import { extractRamGb, extractStorageGb } from "./hardware-signals.ts";
import { type DedicatedGpu, detectDedicatedGpu, isDesignGrade } from "./dedicated-gpu.ts";
import { DISCOUNT_WARRANTY_LINE, ordinal, shortCpu, warrantyLead } from "./listing-title.ts";

/**
 * Título y descripción sugeridos al publicar una laptop desde un link de eBay.
 *
 * Formato fijo y sobrio, sin emojis ni frases de venta:
 *
 *   HP EliteBook 840 G8 14" i5 11va 16GB 512GB SSD
 *
 *   Incluye cargador · 6 meses de garantía · boleta
 *   Si compras con descuento o cupón, la garantía es de 30 días.
 *
 *   - Procesador: Intel Core i5-1145G7 (11va generación)
 *   - RAM: 16 GB
 *   - Disco: 512 GB SSD
 *   - Pantalla: 14"
 *   - Estado: usado, buen estado
 *
 *   Envíos a todo el Perú y entrega en Arequipa.
 *
 * Solo datos que trae eBay (título e item specifics): si un dato no está, su
 * línea no sale. Nada de batería, licencias ni Office. La línea de la
 * garantía con descuento es solo de la tienda: para Facebook la quita
 * facebookDescription (listing-title.ts), que también le agrega "Más fotos:".
 *
 * Es reglas, no IA: determinístico y sin costo por publicación. Deja un
 * puerto (MarketingCopyGenerator) por si algún día se enchufa otra cosa.
 */

export interface MarketingCopyInput {
  title: string;
  descriptionText: string;
  condition: string | null;
  aspects: ListingAspect[];
  cpuLabel: string | null;
  modelTiers: ModelTierConfig[];
}

export interface MarketingCopy {
  title: string;
  description: string;
}

export interface MarketingCopyGenerator {
  generate(input: MarketingCopyInput): MarketingCopy;
}

const MAX_TITLE_LENGTH = 100; // Tope real de Facebook Marketplace.

export const SHIPPING_LINE = "Envíos a todo el Perú y entrega en Arequipa.";

/** "Intel i5 11th gen" -> "Intel Core i5 (11.ª generación)". Formato fijo, sale de cpuPatterns. */
export function simplifyCpu(cpuLabel: string | null): string | null {
  if (!cpuLabel) return null;

  const intel = cpuLabel.match(/^Intel i(\d) (\d{1,2})(?:st|nd|rd|th) gen$/i);
  if (intel) return `Intel Core i${intel[1]} (${intel[2]}.ª generación)`;

  const amd = cpuLabel.match(/^AMD Ryzen (\d) (\d{3,4})$/i);
  if (amd) return `AMD Ryzen ${amd[1]} (serie ${amd[2]})`;

  return cpuLabel;
}

export function brandFromTitle(title: string): string {
  const known = ["Lenovo", "ThinkPad", "Dell", "Latitude", "HP", "EliteBook", "ProBook", "Dynabook", "Toshiba", "Asus", "Acer", "Microsoft", "Surface"];
  const found = known.find((brand) => new RegExp(`\\b${brand}\\b`, "i").test(title));
  // Reordenado: la marca real primero, aunque el título original la tenga
  // después de la línea comercial ("ThinkPad L14 by Lenovo" no existe, pero
  // por si acaso, se prioriza el nombre de fabricante sobre el de línea).
  if (found === "ThinkPad") return "Lenovo";
  if (found === "Latitude" || found === "EliteBook" || found === "ProBook") {
    return found === "Latitude" ? "Dell" : "HP";
  }
  if (found === "Toshiba") return "Dynabook";
  if (found === "Surface") return "Microsoft";
  return found ?? "";
}

/**
 * Grado de condición para el campo `conditionGrade` de REVOLT-LAP: el valor
 * corto en inglés-mayúsculas que ya usa el catálogo en producción
 * ("REFURBISHED" en los productos existentes) — se sigue esa convención en
 * vez de inventar una nueva. Distinto de conditionHeadline, que es la frase
 * en español para el copy de venta.
 */
export function storeConditionGrade(condition: string | null): string {
  return condition && /refurbished/i.test(condition) ? "REFURBISHED" : "USED";
}

// Corta el título en el primer token que ya es una spec, no una descripción
// del equipo: CPU ("i5-1135G7", "Ryzen 5"), RAM/storage ("16GB"), Windows, o
// el separador "|" que usan los vendedores que apilan specs con pipes. Lo que
// queda antes es "Marca + línea + modelo", el comienzo del título.
// El sufijo de CPU Intel puede terminar en letra+dígito ("...1165G7"), no solo
// letras ("...1135U"): [a-z0-9]{0,3} cubre ambos en vez de solo [a-z]{0,2}.
// También corta en el tamaño de pantalla ("14\"", "15.6 in"), en lo que ya es
// ficha (FHD, Touch, Intel, AMD, Core) y en " - ", para que quede "Lenovo
// ThinkPad E14 Gen 2" y no "Lenovo ThinkPad E14 Gen 2 14\" FHD Intel Core".
const SPEC_START_RE =
  /\b(?:i[3579][\s-]?\d{3,5}[a-z0-9]{0,3}\b|ryzen\s*\d|\d{1,3}\s?gb\b|\d\s?tb\b|win(?:dows)?\s?1[01]\b|1[1-7](?:\.\d)?\s?(?:"|”|''|in\b|inch|-inch)|(?:fhd|uhd|qhd|hd\+?|touch(?:screen)?|intel|amd|core|laptop|notebook)\b)|@\s?\d|\||\s[-–—]\s|\(/i;

function extractModelLine(title: string): string {
  const match = title.match(SPEC_START_RE);
  const cut = match ? title.slice(0, match.index) : title;
  return cut.replace(/[-|,\s]+$/, "").trim() || title.trim();
}

const NO_CHARGER_RE = /\bno\s+(?:ac\s+)?(?:charger|power\s+adapter|adapter)\b|charger\s+not\s+included|sin\s+cargador/i;

// Convertible de verdad (la pantalla gira 360°). "Yoga Slim" y "Yoga Pro" no lo son.
const CONVERTIBLE_RE = /\b(?:yoga(?!\s+(?:slim|pro)\b)|x360|2[\s-]?in[\s-]?1|2[\s-]?en[\s-]?1|convertible|flip)\b/i;
const TOUCH_RE = /\btouch\s*-?\s*screen\b|\btouchscreen\b|\btouch\b|táctil/i;
const NOT_TOUCH_RE = /non[\s-]?touch|\bno[\s-]+touch|touch\s*(?:screen)?\s*[:\-]\s*(?:no|none|n\/a|not)\b/i;
const FULL_HD_RE = /\b(?:fhd|full\s*hd|1920\s*x\s*1080|1080p)\b/i;

function aspect(aspects: ListingAspect[], re: RegExp): string | null {
  const value = aspects.find((a) => re.test(a.name))?.value?.trim();
  return value ? value : null;
}

// --- Modelo ---------------------------------------------------------------

// Basura de vendedor que a veces queda antes de la ficha: "*READ", "NEW", "LOT".
const JUNK_TOKEN_RE = /^(?:\*+|\*?read\*?|new|lot|fast|great|good|excellent|mint|refurbished|renewed|grade|[a-c]\+?)$/i;

// Cómo escribe cada fabricante sus líneas, para los títulos en MAYÚSCULAS.
const PROPER_CASE: Record<string, string> = {
  hp: "HP", dell: "Dell", lenovo: "Lenovo", asus: "ASUS", acer: "Acer", msi: "MSI", lg: "LG",
  microsoft: "Microsoft", surface: "Surface", dynabook: "Dynabook", toshiba: "Toshiba", samsung: "Samsung",
  elitebook: "EliteBook", probook: "ProBook", zbook: "ZBook", thinkpad: "ThinkPad", thinkbook: "ThinkBook",
  ideapad: "IdeaPad", latitude: "Latitude", precision: "Precision", xps: "XPS", inspiron: "Inspiron",
  vostro: "Vostro", yoga: "Yoga", gen: "Gen", fury: "Fury", studio: "Studio", firefly: "Firefly",
  dragonfly: "Dragonfly", elite: "Elite", carbon: "Carbon", nano: "Nano", flip: "Flip", power: "Power",
  create: "Create", x360: "x360", titanium: "Titanium", slim: "Slim", pro: "Pro", book: "Book",
  go: "Go", rugged: "Rugged", extreme: "Extreme", portege: "Portégé", tecra: "Tecra", envy: "Envy",
  pavilion: "Pavilion", spectre: "Spectre", chromebook: "Chromebook", travelmate: "TravelMate",
  swift: "Swift", aspire: "Aspire", vivobook: "VivoBook", zenbook: "ZenBook", expertbook: "ExpertBook",
  mobile: "Mobile", workstation: "Workstation", plus: "Plus", max: "Max", ultra: "Ultra",
};

function fixCase(token: string, lenovo: boolean): string {
  const known = PROPER_CASE[token.toLowerCase()];
  if (known) return known;
  if (token !== token.toUpperCase() || !/[A-Z]/.test(token)) return token;
  // ThinkPad T14S / P15V -> T14s / P15v.
  if (lenovo && /^[A-Z]\d{1,2}[SVP]$/.test(token)) return token.slice(0, -1) + token.slice(-1).toLowerCase();
  if (/^[A-Z]{4,}$/.test(token)) return token[0] + token.slice(1).toLowerCase();
  return token;
}

/** "HP ELITEBOOK 840 G8 14\" I5-…" -> "HP EliteBook 840 G8"; con la marca adelante si falta. */
function modelName(title: string, brand: string): string {
  const raw = extractModelLine(title.replace(/\*+\s*read\b\s*\**/gi, " "));
  const lenovo = /lenovo|thinkpad|thinkbook|ideapad|yoga/i.test(`${brand} ${raw}`);
  const tokens = raw
    .split(/\s+/)
    .filter((t) => t && !JUNK_TOKEN_RE.test(t))
    .map((t) => fixCase(t, lenovo));
  let model = tokens.join(" ").trim();
  if (brand && !new RegExp(`^${brand}\\b`, "i").test(model)) model = `${brand} ${model}`.trim();
  return model || brand;
}

// --- Procesador -------------------------------------------------------------

/** Modelo exacto del procesador tal como lo escribió el vendedor: "Intel Core i7-1165G7", "AMD Ryzen 7 PRO 4750U". */
function exactCpuModel(text: string): string | null {
  const intel = text.match(/\b(i[3579])[\s-]?(\d{4,5}[a-z0-9]{0,3})\b/i);
  if (intel) return `Intel Core ${intel[1].toLowerCase()}-${intel[2].toUpperCase()}`;
  const amd = text.match(/\bryzen\s*([3579])\s*(pro\s*)?(\d{4}[a-z]{0,2})\b/i);
  if (amd) return `AMD Ryzen ${amd[1]}${amd[2] ? " PRO" : ""} ${amd[3].toUpperCase()}`;
  return null;
}

/** "11va generación" a partir del número de modelo de Intel (i5-1145G7 -> 11, i7-8650U -> 8). */
function intelGeneration(model: string): string | null {
  const digits = /i[3579]-(\d{4,5})/i.exec(model)?.[1];
  if (!digits) return null;
  const gen = digits.length === 5 || /^1[0-4]/.test(digits) ? Number(digits.slice(0, 2)) : Number(digits[0]);
  return `${ordinal(gen)} generación`;
}

function processorLine(text: string, cpuLabel: string | null): string | null {
  const model = exactCpuModel(text);
  if (model) {
    const gen = /^Intel/.test(model) ? intelGeneration(model) : null;
    return gen ? `${model} (${gen})` : model;
  }
  const simple = simplifyCpu(cpuLabel);
  if (!simple) return null;
  // "Intel Core i5 (11.ª generación)" -> "Intel Core i5 (11va generación)", como en el título.
  return simple.replace(/\((\d{1,2})\.ª generación\)/, (_, g: string) => `(${ordinal(Number(g))} generación)`);
}

// --- RAM y disco -------------------------------------------------------------

function ramGb(title: string, text: string, aspects: ListingAspect[]): number {
  const fromAspect = aspect(aspects, /^ram\s*size$|^memory$|^ram$/i)?.match(/(\d{1,3})\s?gb/i)?.[1];
  if (fromAspect) return Number(fromAspect);
  return extractRamGb(title) || extractRamGb(text);
}

function storageOf(title: string, text: string, aspects: ListingAspect[]): { gb: number; kind: "SSD" | "HDD" | null } {
  const ssdAspect = aspect(aspects, /^ssd\s*capacity$/i);
  const hddAspect = aspect(aspects, /^hard\s*drive\s*capacity$/i);
  const typeAspect = aspect(aspects, /^storage\s*type$/i) ?? "";
  const fromAspect = ssdAspect ?? hddAspect;
  let gb = fromAspect ? extractStorageGb(fromAspect.replace(/(\d)\s?gb/i, "$1GB")) : 0;
  if (!gb) gb = extractStorageGb(title) || extractStorageGb(text);
  if (!gb) return { gb: 0, kind: null };

  const all = `${typeAspect} ${title} ${ssdAspect ? "ssd" : ""}`;
  const ssd = /\b(?:ssd|nvme|m\.?2|solid\s*state|emmc)\b/i.test(all);
  const hdd = /\b(?:hdd|hard\s*disk|sata\s*hdd)\b/i.test(`${typeAspect} ${title}`) || (Boolean(hddAspect) && !ssdAspect);
  return { gb, kind: ssd ? "SSD" : hdd ? "HDD" : null };
}

function sizeLabel(gb: number): string {
  return gb >= 1000 ? `${Math.round(gb / 1000)}TB` : `${gb}GB`;
}

// --- Pantalla y gráfica ------------------------------------------------------

function screenInches(text: string, aspects: ListingAspect[]): string | null {
  const fromAspect = aspect(aspects, /screen\s*size/i)?.match(/\d{2}(?:\.\d)?/)?.[0];
  if (fromAspect) return fromAspect;
  return text.match(/\b(1[1-7](?:\.\d)?)\s?(?:"|”|''|in\b|inch|-inch|pulgadas)/i)?.[1] ?? null;
}

function gpuLabel(gpu: DedicatedGpu, withVram: boolean): string {
  return `${gpu.name}${withVram && gpu.vramStated && gpu.vramGb ? ` ${gpu.vramGb}GB` : ""}`;
}

// --- Estado ------------------------------------------------------------------

/** La condición que declaró el vendedor en eBay, en español. */
function conditionLabel(condition: string | null): string | null {
  if (!condition) return null;
  if (/for\s+parts/i.test(condition)) return "para repuestos o reparar";
  if (/refurbished/i.test(condition)) {
    if (/excellent/i.test(condition)) return "reacondicionado, excelente estado";
    if (/very\s+good/i.test(condition)) return "reacondicionado, muy buen estado";
    if (/good/i.test(condition)) return "reacondicionado, buen estado";
    return "reacondicionado";
  }
  if (/open\s+box/i.test(condition)) return "nuevo, caja abierta";
  if (/^new/i.test(condition)) return "nuevo";
  if (/used|pre-?owned/i.test(condition)) return "usado, buen estado";
  return null;
}

// --- Armado ------------------------------------------------------------------

function fitTitle(attempts: (string | null | undefined)[][]): string {
  for (const parts of attempts) {
    const title = parts.filter(Boolean).join(" ");
    if (title.length <= MAX_TITLE_LENGTH) return title;
  }
  const title = attempts[attempts.length - 1].filter(Boolean).join(" ");
  return title.slice(0, MAX_TITLE_LENGTH).replace(/\s+\S*$/, "");
}

/** Implementación por reglas. Ver el comentario de arriba del archivo. */
export const ruleBasedMarketingCopy: MarketingCopyGenerator = {
  generate(input: MarketingCopyInput): MarketingCopy {
    const aspects = input.aspects ?? [];
    const title = input.title ?? "";
    const aspectsText = aspects.map((a) => `${a.name}: ${a.value}`).join(". ");
    const text = `${title} ${input.descriptionText ?? ""}`;
    const specText = `${title} ${aspectsText}`;

    const brandAspect = aspect(aspects, /^brand$/i);
    const brand = (brandAspect && (PROPER_CASE[brandAspect.toLowerCase()] ?? brandAspect)) || brandFromTitle(title);
    const model = modelName(title, brand);
    const inches = screenInches(specText, aspects);
    const ram = ramGb(title, text, aspects);
    const storage = storageOf(title, text, aspects);
    const gpu = detectDedicatedGpu(text, aspects);
    const integratedGpu = gpu ? null : aspect(aspects, /^gpu$/i)?.replace(/\s+graphics$/i, "").trim() || null;

    const convertible = CONVERTIBLE_RE.test(`${title} ${aspect(aspects, /form\s*factor|features|type/i) ?? ""}`);
    const touch = TOUCH_RE.test(specText) && !NOT_TOUCH_RE.test(specText);
    const fullHd = FULL_HD_RE.test(`${specText} ${aspect(aspects, /resolution/i) ?? ""}`);

    // Título: Marca Modelo Pantalla" [2 en 1 táctil] CPU Gen RAM Disco [Gráfica]
    const cpu = shortCpu(exactCpuModel(specText) ?? simplifyCpu(input.cpuLabel));
    const twoInOne = convertible ? (touch ? "2 en 1 táctil" : "2 en 1") : null;
    const disk = storage.gb ? `${sizeLabel(storage.gb)}${storage.kind ? ` ${storage.kind}` : ""}` : null;
    const screen = inches ? `${inches}"` : null;
    const ramLabel = ram ? `${ram}GB` : null;
    const builtTitle = fitTitle([
      [model, screen, twoInOne, cpu, ramLabel, disk, gpu ? gpuLabel(gpu, true) : null],
      [model, screen, twoInOne, cpu, ramLabel, disk, gpu ? gpuLabel(gpu, false) : null],
      [model, screen, twoInOne, cpu, ramLabel, disk],
      [model, twoInOne, cpu, ramLabel, disk],
    ]);

    // Una sola línea de uso, solo si aplica.
    let useLine: string | null = null;
    if (isDesignGrade(gpu)) {
      const vendor = /^AMD/i.test(gpu.name) ? "AMD" : "NVIDIA";
      useLine = `Con gráfica ${vendor} dedicada, para AutoCAD, Revit, SketchUp y programación.`;
    } else if (convertible) {
      useLine = touch ? "Laptop y tablet en uno: la pantalla táctil gira 360°." : "Laptop y tablet en uno: la pantalla gira 360°.";
    }

    const screenDetails = [fullHd ? "Full HD" : null, touch ? "táctil" : null].filter(Boolean).join(" ");
    const screenValue = inches
      ? `${inches}"${screenDetails ? ` ${screenDetails}` : ""}${convertible ? ", convertible 360°" : ""}`
      : null;
    const condition = conditionLabel(input.condition);
    const specLines = [
      ["Procesador", processorLine(specText, input.cpuLabel)],
      ["RAM", ram ? `${ram} GB` : null],
      ["Disco", storage.gb ? `${sizeLabel(storage.gb).replace(/(\d)(GB|TB)/, "$1 $2")}${storage.kind ? ` ${storage.kind}` : ""}` : null],
      ["Gráfica", gpu ? `${gpuLabel(gpu, true).replace(/(\d)GB$/, "$1 GB")} dedicada` : integratedGpu],
      ["Pantalla", screenValue],
      ["Estado", condition],
    ]
      .filter((pair): pair is [string, string] => Boolean(pair[1]))
      .map(([label, value]) => `- ${label}: ${value}`);

    const hasCharger = !NO_CHARGER_RE.test(text);
    const blocks = [
      `${warrantyLead(hasCharger)}\n${DISCOUNT_WARRANTY_LINE}`,
      useLine,
      specLines.length ? specLines.join("\n") : null,
      SHIPPING_LINE,
    ].filter(Boolean);

    return { title: builtTitle, description: blocks.join("\n\n") };
  },
};
