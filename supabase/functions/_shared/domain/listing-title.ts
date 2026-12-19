/**
 * Título y primera línea del aviso de Facebook Marketplace.
 *
 * En el celular la gente compara miniaturas de muchos vendedores del mismo
 * modelo: el título tiene que decir QUÉ es ("ThinkPad X1 Yoga i7 12va 16GB
 * 512GB"), no "Laptop Lenovo — de gama alta…". Lo que separa a REVOLT de los
 * demás que venden las mismas ThinkPad (garantía y boleta) va en la primera
 * línea de la descripción y en la franja de la portada.
 *
 * Las laptops nuevas ya traen título y texto con el formato de sale-copy.ts;
 * esto arma el de Facebook para las que se publicaron antes con otro formato.
 * Se prueba con Node (que entiende TypeScript) sin tener Deno.
 */
import { facebookDescription, isSaleCopy } from "./sale-copy.ts";
import { LEAD_LINE } from "./sale-terms.ts";

export { WARRANTY_MONTHS } from "./sale-terms.ts";

/** Primera línea de la descripción de Facebook (la misma de las laptops nuevas). */
export const TRUST_LEAD = LEAD_LINE;
// Reconoce las versiones anteriores de la línea, para reemplazarlas sin duplicarla.
const TRUST_LEAD_RE =
  /^(?:✅ (?:Con boleta y \d+ meses? de garantía|\d+ meses? de garantía y boleta)\.?|Incluye cargador · .*)$/u;

export interface ListingTitleInput {
  /** Nombre del producto en la tienda (a veces genérico: "Laptop Lenovo — de gama alta…"). */
  name: string;
  /** Descripción ya pasada a texto plano (storeDescriptionToText). */
  descriptionText?: string | null;
  brand?: string | null;
  processor?: string | null;
  ram?: string | null;
  storage?: string | null;
  /** Specs extra de la tienda; se usa la de etiqueta "GPU" si hay. */
  specs?: { label: string; value: string }[] | null;
}

const ORDINAL_SUFFIX: Record<number, string> = {
  4: "ta", 5: "ta", 6: "ta", 7: "ma", 8: "va", 9: "na", 10: "ma", 11: "va", 12: "va", 13: "va", 14: "va",
};

function ordinal(gen: number): string {
  return `${gen}${ORDINAL_SUFFIX[gen] ?? "va"}`;
}

/** "Intel Core i7-1265U (12.ª gen.)" → "i7 12va"; "AMD Ryzen 7 PRO 5850U" → "Ryzen 7 5850U". */
export function shortCpu(processor: string | null | undefined): string | null {
  const p = (processor ?? "").trim();
  if (!p) return null;

  const ultra = /\bultra\s*([3579])\b/i.exec(p);
  if (ultra) return `Ultra ${ultra[1]}`;

  const ryzen = /\bryzen\s*([3579])(?:\s*pro)?(?:\s+(\d{4}[a-z]{0,2}))?/i.exec(p);
  if (ryzen) return `Ryzen ${ryzen[1]}${ryzen[2] ? ` ${ryzen[2].toUpperCase()}` : ""}`;

  const intel = /\bi([3579])(?:[\s-]?(\d{4,5}))?/i.exec(p);
  if (!intel) return null;
  // La generación que escribió el dueño en la ficha manda; si no, del número de modelo.
  const declared = /(\d{1,2})\s*(?:\.\s*)?(?:ª|a|va|ma|na|ta|st|nd|rd|th)?\.?\s*gen/i.exec(p);
  let gen: number | null = declared ? Number(declared[1]) : null;
  if (gen == null && intel[2]) {
    const digits = intel[2];
    gen = digits.length === 5 || /^1[1-4]/.test(digits) ? Number(digits.slice(0, 2)) : Number(digits[0]);
  }
  return gen ? `i${intel[1]} ${ordinal(gen)}` : `i${intel[1]}`;
}

/** "16GB DDR4" → "16GB". */
function shortRam(ram: string | null | undefined): string | null {
  const m = /(\d{1,3})\s?gb/i.exec(ram ?? "");
  return m ? `${m[1]}GB` : null;
}

/** "512GB NVMe SSD" → "512GB"; "1TB SSD" → "1TB"; un disco mecánico lleva "HDD". */
function shortStorage(storage: string | null | undefined): string | null {
  const m = /(\d+(?:\.\d+)?)\s?(tb|gb)/i.exec(storage ?? "");
  if (!m) return null;
  const hdd = /\bhdd\b/i.test(storage ?? "") ? " HDD" : "";
  return `${m[1]}${m[2].toUpperCase()}${hdd}`;
}

/** "NVIDIA RTX A2000 4GB" → "RTX A2000 4GB"; solo si es corta. */
function shortGpu(specs: ListingTitleInput["specs"]): string | null {
  const gpu = specs?.find((s) => /^gpu$|gr[aá]fica|video/i.test(s.label))?.value?.trim();
  if (!gpu) return null;
  const clean = gpu.replace(/\b(nvidia|amd|geforce|radeon\s+(?=rx))\s*/gi, "").replace(/\s+/g, " ").trim();
  return clean && clean.length <= 22 ? clean : null;
}

// Donde empieza la ficha dentro de un nombre: CPU, RAM/disco, pantalla, Windows, separadores.
const SPEC_START_RE =
  /\b(?:i[3579](?:[\s-]?\d{3,5}[a-z0-9]{0,3})?\b|ryzen\s*\d|core\b|intel\b|amd\b|\d{1,3}\s?gb\b|\d\s?tb\b|win(?:dows)?\s?1[01]\b|1[1-7](?:\.\d)?\s?(?:"|”|''|in\b|inch|pulgadas)|fhd|uhd|qhd|touch)|\||\s[-–—]\s|\(|,/i;

function cutAtSpecs(text: string): string {
  const m = SPEC_START_RE.exec(text);
  return (m ? text.slice(0, m.index) : text).replace(/[-|,:\s]+$/, "").trim();
}

/**
 * El modelo ("Lenovo ThinkPad X1 Yoga Gen 7"). Se busca en este orden:
 * 1. el encabezado de la descripción ("🟦 Rendimiento de Alta Gama: Lenovo ThinkPad X1 Yoga Gen 7"),
 * 2. el nombre de la tienda, si no es el genérico "Laptop <marca> — …",
 * 3. la marca.
 */
export function modelOf(input: ListingTitleInput): string | null {
  const headline = /^🟦[^:\n]*:\s*(.+)$/mu.exec(input.descriptionText ?? "");
  if (headline) {
    const model = cutAtSpecs(headline[1]);
    if (model.length >= 3) return model;
  }
  const name = input.name.replace(/\s+/g, " ").trim();
  if (name && !/^laptop\s+\S+\s*(?:[—–-]|$)/i.test(name)) {
    const model = cutAtSpecs(name.replace(/^laptop\s+/i, ""));
    if (model.length >= 3) return model;
  }
  const brand = input.brand?.trim() || /^laptop\s+(\S+)/i.exec(name)?.[1] || "";
  return brand && !/^otro$/i.test(brand) ? brand : null;
}

/**
 * "Lenovo ThinkPad X1 Yoga Gen 7 i7 12va 16GB 512GB RTX A500 4GB".
 * Si no hay modelo ni specs, devuelve null y se usa el nombre de la tienda.
 */
export function marketplaceListingTitle(input: ListingTitleInput, max = 100): string | null {
  // Las nuevas ya se llaman "HP EliteBook 840 G8 14\" i5 11va 16GB 512GB SSD": se usa tal cual.
  const name = input.name.replace(/\s+/g, " ").trim();
  if (!/^laptop\s/i.test(name) && /\d\s?(?:gb|tb)\b/i.test(name) && name.length <= max) return name;
  const model = modelOf(input);
  const cpu = shortCpu(input.processor);
  const ram = shortRam(input.ram);
  const storage = shortStorage(input.storage);
  const gpu = shortGpu(input.specs);
  if (!model || (!cpu && !ram && !storage)) return null;

  // Si no entra, sale primero la gráfica, después la marca del modelo.
  const attempts = [
    [model, cpu, ram, storage, gpu],
    [model, cpu, ram, storage],
    [model.replace(/^(lenovo|dell|hp|asus|acer|microsoft|apple|msi|samsung|lg)\s+/i, ""), cpu, ram, storage],
  ];
  for (const parts of attempts) {
    const title = parts.filter(Boolean).join(" ");
    if (title.length <= max) return title;
  }
  return attempts[attempts.length - 1].filter(Boolean).join(" ").slice(0, max).replace(/\s+\S*$/, "");
}

/** Pone (o actualiza) la línea de boleta y garantía como primera línea, sin duplicarla. */
export function withTrustLead(text: string): string {
  if (isSaleCopy(text)) return facebookDescription(text);
  const body = text
    .split("\n")
    .filter((line) => !TRUST_LEAD_RE.test(line.trim()))
    .join("\n")
    .trim();
  return body ? `${TRUST_LEAD}\n\n${body}` : TRUST_LEAD;
}
