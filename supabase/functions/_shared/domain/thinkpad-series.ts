/**
 * La guía comercial del dueño por serie de ThinkPad, más lo que realmente se
 * vendió de cada una. COPIA del texto de DEAL-WEB/src/domain/flyer.ts
 * (THINKPAD_SERIES, el de los flyers): si se cambia allá, se cambia acá.
 *
 * Se usa para el aviso de Telegram (serie, gancho y ganancia estimada) y para
 * el texto de la tienda y Facebook (cliente ideal y puntos fuertes). No
 * descarta ni baja el puntaje de nada: solo informa.
 */
export interface ThinkPadSeries {
  series: string;
  /** Título gancho (el del flyer). */
  hook: string;
  /** Enfoque comercial, una frase. */
  focus: string;
  idealClient: string;
  highlights: string[];
}

export interface ResaleReference {
  /** Lo que se vendió, para mostrarlo tal cual: "T14 Gen 2i". */
  model: string;
  /** Precio de venta real, en soles. */
  salePen: number;
  /** Costo en eBay, en dólares. */
  costUsd: number;
}

interface SeriesEntry extends ThinkPadSeries {
  re: RegExp;
  /** Ventas reales de esta serie (dic 2026). Vacío = todavía ninguna. */
  sales: ResaleReference[];
}

// De la más específica a la más general: "X1" antes que "X", y el modelo puede
// venir sin "ThinkPad" ("Lenovo X1 Carbon", "Lenovo P15s Gen 2").
const SERIES: SeriesEntry[] = [
  {
    re: /\bx1\b|\byoga\s*x1\b/i,
    series: "X1",
    hook: "Ejecutiva Elite",
    focus: "Máxima distinción, ligereza extrema y acabados top",
    idealClient: "Gerentes, directivos, usuarios exigentes",
    // Sin "(fibra de carbono)": la X1 Yoga es de aluminio. Se agrega solo en la
    // Carbon (ver seriesHighlights).
    highlights: ["Materiales de alta ingeniería", "Peso pluma", "Pantalla y diseño superior"],
    sales: [{ model: "X1 Yoga Gen 5", salePen: 1600, costUsd: 199 }],
  },
  {
    re: /\bthink\s*pad\s*p\d|\bp1[4-7][sv]?\s*(?:gen|g)\s*\d|\bp1\s*(?:gen|g)\s*\d|\bp5[0-3]s?\b|\bp1[4-7][sv]\b/i,
    series: "P",
    hook: "Workstation Pro",
    focus: "Potencia bruta para proyectos exigentes",
    idealClient: "Ingenieros, arquitectos, diseñadores, editores",
    highlights: ["Gráficos dedicados de alto nivel", "Rendimiento extremo", "Certificada para CAD, 3D y render"],
    sales: [{ model: "P15s Gen 2 con T500", salePen: 1890, costUsd: 199 }],
  },
  {
    re: /\bthink\s*pad\s*t\d|\bt1[46]s?\s*(?:gen|g)\s*\d|\bt4[89]0s?\b/i,
    series: "T",
    hook: "Estándar Corporativo",
    focus: "La favorita de las empresas por su resistencia",
    idealClient: "Ejecutivos, analistas, trabajo intensivo",
    highlights: ["Construcción ultra resistente", "Batería de larga duración", "Seguridad de nivel empresarial"],
    sales: [
      { model: "T14 Gen 2i", salePen: 1500, costUsd: 193 },
      { model: "T14s Gen 1", salePen: 1450, costUsd: 199 },
    ],
  },
  {
    re: /\bthink\s*pad\s*x\d|\bx13\s*(?:gen|g|yoga)|\bx(?:280|380|390|395)\b/i,
    series: "X",
    hook: "Movilidad Total",
    focus: "Compacta, ligera y lista para cualquier lugar",
    idealClient: "Consultores, viajeros, trabajo en movimiento",
    highlights: ["Súper liviana y fácil de llevar", "Formato compacto", "Gran autonomía fuera de oficina"],
    sales: [],
  },
  {
    re: /\bthink\s*pad\s*l\d|\bl1[3-6]\s*(?:gen|g|yoga)\s*\d?/i,
    series: "L",
    hook: "Productividad Smart",
    focus: "Equilibrio perfecto entre potencia y versatilidad",
    idealClient: "Profesionales, oficinas, trabajo híbrido",
    highlights: ["Gran capacidad de ampliación (RAM/SSD)", "Fluidez constante", "Resistente al uso diario"],
    sales: [{ model: "L15 Gen 2 i7 11.ª", salePen: 1400, costUsd: 193 }],
  },
  {
    re: /\bthink\s*pad\s*e\d|\be1[456]\s*(?:gen|g)\s*\d/i,
    series: "E",
    hook: "Esencial Business",
    focus: "Rendimiento confiable para el día a día",
    idealClient: "Estudiantes, emprendedores, home office",
    highlights: ["Teclado legendario ThinkPad", "Rápida para multitarea", "Diseño moderno y ágil"],
    sales: [{ model: "E14 Gen 3 Ryzen 5 5500U", salePen: 1400, costUsd: 199 }],
  },
];

/**
 * Otras líneas que no son ThinkPad pero ya tienen una venta de referencia.
 * Sin gancho ni texto de serie: solo la referencia de precio.
 */
const OTHER_REFERENCES: { re: RegExp; label: string; sales: ResaleReference[] }[] = [
  {
    re: /\bthink\s*book\b/i,
    label: "ThinkBook",
    sales: [{ model: "ThinkBook casi nueva i5 11.ª", salePen: 1350, costUsd: 187 }],
  },
];

// Que sea una Lenovo/ThinkPad: "T14" o "L15" sueltos podrían ser otra cosa.
const LENOVO_RE = /\b(?:lenovo|think\s*pad)\b|\bx1\s*(?:carbon|yoga|nano|extreme)\b/i;

/** La serie del título, o null si no es una ThinkPad reconocible. */
export function thinkPadSeriesOf(title: string): ThinkPadSeries | null {
  if (!LENOVO_RE.test(title) || /\bthink\s*book\b/i.test(title)) return null;
  const hit = SERIES.find((s) => s.re.test(title));
  if (!hit) return null;
  const { re: _re, sales: _sales, ...series } = hit;
  return series;
}

export interface ResaleEstimate {
  /** "Serie T" o "ThinkBook". */
  label: string;
  /** Lo que se vendió (o el promedio si hay varias). */
  reference: string;
  salePen: number;
  /** Venta de referencia menos (precio + flete) × tipo de cambio. */
  profitPen: number;
}

/**
 * Ganancia aproximada si esta se vende como la(s) de referencia. Usa el mismo
 * flete y tipo de cambio que el precio sugerido (publishMarkupFlatUsd y
 * publishUsdToPenRate). Es una referencia de UNA o dos ventas: orienta, no
 * decide nada.
 */
export function estimateResale(
  title: string,
  priceUsd: number | null,
  costs: { freightUsd: number; usdToPen: number },
): ResaleEstimate | null {
  if (priceUsd == null) return null;
  const series = thinkPadSeriesOf(title);
  const entry = series
    ? { label: `Serie ${series.series}`, sales: SERIES.find((s) => s.series === series.series)!.sales }
    : OTHER_REFERENCES.find((o) => o.re.test(title));
  if (!entry || entry.sales.length === 0) return null;
  const salePen = Math.round(entry.sales.reduce((sum, s) => sum + s.salePen, 0) / entry.sales.length);
  const reference = entry.sales.map((s) => `${s.model} a S/ ${s.salePen.toLocaleString("es-PE")}`).join(", ");
  const costPen = (priceUsd + costs.freightUsd) * costs.usdToPen;
  return { label: entry.label, reference, salePen, profitPen: Math.round(salePen - costPen) };
}

/**
 * Los puntos fuertes de la serie sin prometer de más: "Gráficos dedicados"
 * solo si el equipo los tiene (hay P14s con gráfica integrada), y la fibra de
 * carbono solo en la X1 Carbon.
 */
export function seriesHighlights(series: ThinkPadSeries, title: string, hasDedicatedGpu: boolean): string[] {
  return series.highlights
    .filter((h) => hasDedicatedGpu || !/gráficos dedicados/i.test(h))
    .map((h) => (/materiales de alta ingeniería/i.test(h) && /\bcarbon\b/i.test(title) ? `${h} (fibra de carbono)` : h));
}
