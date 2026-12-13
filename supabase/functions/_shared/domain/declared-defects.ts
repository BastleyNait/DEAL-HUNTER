import { outsideContextMatches } from "./hardware-signals.ts";

/**
 * Componentes que el vendedor declara con falla ("Camera not working",
 * "DEFECTIVE LEFT USB-C", "hotspots on the display"). No descartan la laptop:
 * bajan lo que se puede pedir por ella (domain/resale-estimate.ts).
 */
export interface DeclaredDefect {
  /** Nombre del componente, para contar cada uno una sola vez. */
  part: string;
  /** Soles que baja la venta. */
  discountPen: number;
  /** Lo que escribió el vendedor ("DEFECTIVE CAMERA"), para mostrarlo. */
  quote: string;
}

// El comprador lo nota al probarla: cámara, teclado, pantalla. Con un puerto o
// el parlante malo se vende con rebaja; huella o red casi no pesan.
const SERIOUS = 600;
const NOTICEABLE = 300;
const MINOR = 150;

const PARTS: { part: string; discountPen: number; words: string }[] = [
  { part: "cámara", discountPen: SERIOUS, words: "web\\s?cam(?:era)?|camera" },
  { part: "teclado", discountPen: SERIOUS, words: "keyboard(?!\\s+back\\s?light)|kb|keys?(?!\\s*functions?)" },
  { part: "touchpad", discountPen: SERIOUS, words: "track\\s?pad|touch\\s?pad|mouse\\s?pad" },
  { part: "pantalla táctil", discountPen: SERIOUS, words: "touch\\s?screen" },
  { part: "puerto", discountPen: NOTICEABLE, words: "usb(?:[\\s-]?[ac])?|type[\\s-]?c|thunderbolt|hdmi|charging\\s+port|power\\s+(?:port|jack)|(?:left|right|one)\\s+ports?" },
  { part: "sonido", discountPen: NOTICEABLE, words: "speakers?|audio|sound" },
  { part: "micrófono", discountPen: NOTICEABLE, words: "mic(?:rophone)?" },
  { part: "wifi", discountPen: NOTICEABLE, words: "wi-?fi|bluetooth" },
  { part: "huella", discountPen: MINOR, words: "finger\\s?print(?:\\s+(?:reader|scanner|sensor))?" },
  { part: "lector", discountPen: MINOR, words: "(?:sd|smart)?\\s?card\\s+(?:reader|slot)" },
  { part: "red", discountPen: MINOR, words: "ethernet|rj-?45" },
  { part: "luz del teclado", discountPen: MINOR, words: "back\\s?light" },
  { part: "trackpoint", discountPen: MINOR, words: "track\\s?point" },
];

// Entre el componente y la falla, sin cambiar de oración. El punto de "USB 3.0"
// no corta; una resolución sí: "Webcam 720p HD Keyboard Defective" es una ficha
// seguida de otra.
const GAP = (max: number) => `(?:(?!\\d{3,4}p\\b)[^.!?\\n|•;:]|\\.(?=\\d)){0,${max}}?`;
const FAILS_AFTER =
  "(?:not\\s+(?:fully\\s+)?(?:working|functional|functioning|work)|(?:does\\s*not|doesn'?t|do\\s*not|don'?t|did\\s+not|won'?t)\\s+(?:work|function|charge)|non[\\s-]?(?:functional|working)|is\\s+not\\s+detected|defective|faulty|inoperable|is\\s+(?:dead|broken|bad))";
const FAILS_BEFORE = "(?:defective|faulty|inoperable|non[\\s-]?(?:functional|working)|broken|bad|dead)";

const COMPILED = PARTS.map(({ part, discountPen, words }) => ({
  part,
  discountPen,
  re: new RegExp(
    `\\b(?:${words})\\b${GAP(30)}\\b${FAILS_AFTER}\\b|\\b${FAILS_BEFORE}\\s+(?:(?:left|right|front|rear|side|the|one)\\s+){0,2}(?:${words})\\b`,
    "i",
  ),
}));

// Manchas o marcas de calor en la pantalla. Un píxel muerto o un punto chico
// no cuenta: el dueño las vende igual.
const SCREEN_MARKS_RE =
  /\bhot\s?spots?\b|\bdiscolou?r(?:ed|ation)\b[^.!?\n|•]{0,25}?\b(?:on|in)\s+(?:the\s+)?(?:screen|display|lcd)\b|\b(?:screen|display|lcd)\b[^.!?\n|•]{0,20}?\b(?:discolou?r(?:ed|ation)|burn[\s-]?in|delaminat\w+)\b/i;

// Política de la tienda, plantillas de prueba y leyendas de grado: no hablan
// de esta laptop.
const TEMPLATE_RE =
  /return|refund|warrant|guarant|polic|\bif\b|\bmay\b|\bmight\b|\bcould\b|\bshould\b|\bunless\b|exclud|except|e\.g|such\s+as|\blike\b|focus\s+materials|examples?\b|definition|\bitems\b|units\b|possible|free\s+of|noted\s+in|condition\s+description/i;

export function findDeclaredDefects(text: string): DeclaredDefect[] {
  const found: DeclaredDefect[] = [];
  for (const { part, discountPen, re } of COMPILED) {
    const [quote] = outsideContextMatches(text, re, TEMPLATE_RE);
    if (quote) found.push({ part, discountPen, quote });
  }
  const [marks] = outsideContextMatches(text, SCREEN_MARKS_RE, TEMPLATE_RE);
  if (marks) found.push({ part: "pantalla", discountPen: SERIOUS, quote: marks });
  return found;
}

/** Agrega las fallas a la nota de la oferta: es lo que explica por qué bajó la venta. */
export function withDefectNote(note: string | null, text: string): string | null {
  const quotes = [...new Set(findDeclaredDefects(text).map((d) => d.quote.trim()))];
  return [...quotes, note].filter(Boolean).join(" · ") || null;
}
