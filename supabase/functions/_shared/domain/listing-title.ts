/**
 * Título y texto del aviso de Facebook Marketplace, y las constantes de garantía.
 *
 * En el celular la gente compara miniaturas de muchos vendedores del mismo
 * modelo: el título tiene que decir QUÉ es ("ThinkPad X1 Yoga i7 12va 16GB
 * 512GB SSD"), no "Laptop Lenovo — de gama alta…". La boleta y la garantía van
 * en la primera línea de la descripción.
 *
 * Sin imports a propósito: se prueba con Node sin tener Deno.
 */

/** Meses de garantía. Tiene que coincidir con WARRANTY_MONTHS de REVOLT-LAP (src/lib/config/site.ts). */
export const WARRANTY_MONTHS = 6;

/** Días de garantía si se compra con descuento o cupón (solo se dice en la tienda, no en Facebook). */
export const DISCOUNT_WARRANTY_DAYS = 30;

/** Segunda línea de la descripción de la tienda. En Facebook se quita. */
export const DISCOUNT_WARRANTY_LINE = `Si compras con descuento o cupón, la garantía es de ${DISCOUNT_WARRANTY_DAYS} días.`;
const DISCOUNT_WARRANTY_RE = /descuento|cup[oó]n/i;

/** Primera línea de la descripción: "Incluye cargador · 6 meses de garantía · boleta". */
export function warrantyLead(hasCharger: boolean): string {
  return [hasCharger ? "Incluye cargador" : null, `${WARRANTY_MONTHS} meses de garantía`, "boleta"]
    .filter(Boolean)
    .join(" · ");
}

/** Primera línea para un texto viejo que no la trae (sin decir nada del cargador, que no se sabe). */
const FALLBACK_LEAD = `Con boleta y ${WARRANTY_MONTHS} meses de garantía.`;
// La línea vieja con ✅, para no dejarla duplicada en textos guardados antes.
const OLD_TRUST_LEAD_RE = /^✅ Con boleta y \d+ meses? de garantía\.?$/u;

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

/** 11 -> "11va", 8 -> "8va", 10 -> "10ma". */
export function ordinal(gen: number): string {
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
  const declared = /(\d{1,2})\s*(?:\.\s*)?(?:ª|a|va|ma|na|ta)?\.?\s*gen/i.exec(p);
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

/** "512GB NVMe SSD" → "512GB SSD"; "1TB SSD" → "1TB SSD". */
function shortStorage(storage: string | null | undefined): string | null {
  const m = /(\d+(?:\.\d+)?)\s?(tb|gb)/i.exec(storage ?? "");
  if (!m) return null;
  const kind = /\bhdd\b/i.test(storage ?? "") ? "HDD" : "SSD";
  return `${m[1]}${m[2].toUpperCase()} ${kind}`;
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
  /\b(?:i[3579][\s-]?\d{3,5}[a-z0-9]{0,3}\b|ryzen\s*\d|core\b|intel\b|amd\b|\d{1,3}\s?gb\b|\d\s?tb\b|win(?:dows)?\s?1[01]\b|1[1-7](?:\.\d)?\s?(?:"|”|''|in\b|inch|pulgadas)|fhd|uhd|qhd|touch)|\||\s[-–—]\s|\(|,/i;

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
 * "Lenovo ThinkPad X1 Yoga Gen 7 i7 12va 16GB 512GB SSD", para fichas viejas
 * cuyo nombre es el genérico "Laptop <marca> — …".
 * Si no hay modelo ni specs, devuelve null y se usa el nombre de la tienda.
 */
export function marketplaceListingTitle(input: ListingTitleInput, max = 100): string | null {
  const model = modelOf(input);
  const cpu = shortCpu(input.processor);
  const ram = shortRam(input.ram);
  const storage = shortStorage(input.storage);
  const gpu = shortGpu(input.specs);
  if (!model || (!cpu && !ram && !storage)) return null;

  // Si no entra, sale primero la gráfica, después el "SSD", después la marca del modelo.
  const attempts = [
    [model, cpu, ram, storage, gpu],
    [model, cpu, ram, storage],
    [model, cpu, ram, storage?.replace(/ SSD$/, "")],
    [model.replace(/^(lenovo|dell|hp|asus|acer|microsoft|apple|msi|samsung|lg)\s+/i, ""), cpu, ram, storage?.replace(/ SSD$/, "")],
  ];
  for (const parts of attempts) {
    const core = parts.filter(Boolean).join(" ");
    if (core.length <= max) return core;
  }
  const core = attempts[attempts.length - 1].filter(Boolean).join(" ");
  return core.slice(0, max).replace(/\s+\S*$/, "");
}

const GENERIC_NAME_RE = /^laptop\s+\S+\s*(?:[—–-]|$)/i;

/**
 * Título del aviso de Facebook: el mismo nombre que tiene en la tienda (el que
 * se confirmó en el modal "Publicar"). Solo las fichas viejas con el nombre
 * genérico "Laptop HP — de gama alta…" se rearman con modelo y specs.
 */
export function facebookTitle(input: ListingTitleInput, max = 100): string | null {
  const name = input.name.replace(/\s+/g, " ").trim();
  if (name && !GENERIC_NAME_RE.test(name)) return name;
  return marketplaceListingTitle(input, max);
}

/**
 * La descripción de la tienda, lista para Facebook: sin la línea de la
 * garantía con descuento (en Facebook solo van los 6 meses) y, si el texto es
 * viejo y no arranca con la garantía, con una primera línea que la diga.
 */
export function facebookDescription(text: string): string {
  const body = text
    .split("\n")
    .filter((line) => {
      const t = line.trim();
      return !OLD_TRUST_LEAD_RE.test(t) && !(/garant[ií]a/i.test(t) && DISCOUNT_WARRANTY_RE.test(t));
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const firstLine = body.split("\n")[0] ?? "";
  if (/garant[ií]a/i.test(firstLine)) return body;
  return body ? `${FALLBACK_LEAD}\n\n${body}` : FALLBACK_LEAD;
}
