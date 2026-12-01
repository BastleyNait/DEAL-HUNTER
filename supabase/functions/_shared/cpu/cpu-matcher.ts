import type { CpuMatch, CpuMatcher, SearchConfig } from "../domain/types.ts";

/**
 * Los patrones tipo `\bi7…12\d{3}\b|(?=.*\bi7\b)(?=.*\b12th gen\b)` tienen
 * alternativas que son solo lookaheads `(?=.*…)`. Sin ancla, el motor las
 * prueba en CADA posición del texto y cada prueba recorre el resto: cuadrático.
 * Con ~3.000 avisos por corrida eso era ~1 s de CPU y tumbaba la función
 * (WORKER_RESOURCE_LIMIT, dic 2026).
 *
 * Como solo se usa test(), anclar esas alternativas al inicio de línea da
 * exactamente el mismo resultado: si `(?=.*X)` vale en alguna posición, vale
 * también al inicio de esa línea (`.` no cruza saltos de línea). Solo se tocan
 * las alternativas de nivel superior; las que están dentro de un grupo quedan
 * igual.
 */
export function anchorLookaheadAlternatives(pattern: string): string {
  const LOOK = "(?=.*";
  const ANCHOR = "(?:^|(?<=\\n))";
  let out = "";
  let depth = 0;
  let inClass = false;
  let atAltStart = true;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (depth === 0 && !inClass && atAltStart && pattern.startsWith(LOOK, i)) out += ANCHOR;
    atAltStart = false;
    out += c;
    if (c === "\\") {
      if (i + 1 < pattern.length) out += pattern[++i];
      continue;
    }
    if (inClass) {
      if (c === "]") inClass = false;
      continue;
    }
    if (c === "[") inClass = true;
    else if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === "|" && depth === 0) atAltStart = true;
  }
  return out;
}

/** Construye un CpuMatcher a partir de los patrones definidos en el SearchConfig activo. */
export function createCpuMatcher(config: SearchConfig): CpuMatcher {
  const compiled = config.cpuPatterns.map((p) => ({
    label: p.label,
    tier: p.tier,
    regex: new RegExp(anchorLookaheadAlternatives(p.pattern), p.flags),
  }));

  return {
    match(title: string): CpuMatch | null {
      for (const p of compiled) {
        if (p.regex.test(title)) return { label: p.label, tier: p.tier };
      }
      return null;
    },
  };
}

export function maxCpuTier(config: SearchConfig): number {
  return Math.max(1, ...config.cpuPatterns.map((p) => p.tier));
}
