/**
 * Avisos antes de publicar: frases del título o la descripción de eBay que
 * suelen esconder un problema ("*READ", "cracked", "no charger", "BIOS
 * password"…). No bloquean nada: el modal las muestra arriba para que se lean
 * antes de confirmar.
 *
 * Sin imports a propósito: se prueba con Node sin tener Deno.
 */

const WARNING_PATTERNS: RegExp[] = [
  // "READ" solo en mayúsculas ("*READ", "PLEASE READ"): en minúsculas aparece en cualquier texto.
  /\bREAD\b/,
  /\bplease\s+read\b/i,
  /\bfor\s+parts\b/i,
  /\bcrack(?:ed|s)?\b/i,
  /\bdamage[ds]?\b/i,
  /\bmissing\b/i,
  /\bno\s+(?:ac\s+)?(?:charger|power\s+adapter|adapter)\b|\bcharger\s+not\s+included\b/i,
  /\blocked\b/i,
  /\bbios\s+(?:password|pass|pw)\b/i,
];

const CONTEXT_CHARS = 45;
const MAX_WARNINGS = 6;

function snippet(text: string, index: number, length: number): string {
  const start = Math.max(0, index - CONTEXT_CHARS);
  const end = Math.min(text.length, index + length + CONTEXT_CHARS);
  const piece = text.slice(start, end).replace(/\s+/g, " ").trim();
  return `${start > 0 ? "…" : ""}${piece}${end < text.length ? "…" : ""}`;
}

/** "cracked (descripción): …the palm rest is cracked near the…". Una por frase, como mucho seis. */
export function listingWarnings(title: string, descriptionText: string): string[] {
  const sources: [string, string][] = [
    ["título", title ?? ""],
    ["descripción", descriptionText ?? ""],
  ];
  const out: string[] = [];
  for (const re of WARNING_PATTERNS) {
    for (const [where, text] of sources) {
      const m = re.exec(text);
      if (!m) continue;
      out.push(`${m[0].trim()} (${where}): ${snippet(text, m.index, m[0].length)}`);
      break;
    }
    if (out.length >= MAX_WARNINGS) break;
  }
  return out;
}
