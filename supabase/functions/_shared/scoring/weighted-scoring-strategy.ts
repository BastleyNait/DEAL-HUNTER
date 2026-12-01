import type { ListingDetail, ScoreFactor, ScoringContext, ScoringResult, ScoringStrategy, SearchConfig } from "../domain/types.ts";
import { createModelFactor, DEFAULT_SCORE_FACTORS } from "./factors.ts";
import { createScorePenalties, penaltyPoints } from "./penalties.ts";
import { gpuOf, gpuScoreBonus } from "../domain/gpu-priority.ts";
import { extractRamGb } from "../domain/hardware-signals.ts";

/**
 * Combina una lista de ScoreFactor pluggeable en un puntaje 0-100. Agregar un
 * factor nuevo (ej. "cantidad de puertos", "peso") es sumarlo a la lista sin
 * tocar esta clase — Open/Closed.
 */
export function createWeightedScoringStrategy(
  config: SearchConfig,
  factors: ScoreFactor[] = [
    ...DEFAULT_SCORE_FACTORS,
    createModelFactor(config.modelTiers, config.modelFallbackWeight),
  ],
): ScoringStrategy {
  const penalties = createScorePenalties(config.scorePenalties);
  const modelStarts = (config.overBudgetPenalty?.modelStarts ?? []).map((m) => ({
    re: new RegExp(m.pattern, m.flags),
    startUsd: m.startUsd,
  }));

  return {
    score(listing: ListingDetail, ctx: ScoringContext): ScoringResult {
      const weighted = factors.reduce((sum, factor) => sum + factor.score(listing, ctx) * factor.weight, 0);
      // Las penalizaciones se restan antes de decidir si es ofertaza, así una
      // Latitude que quedaba justo en el umbral deja de serlo.
      // Una penalización negativa suma (ej. "Incluye cargador"), así que se
      // acota también por arriba.
      // Y una gráfica dedicada suma: es el tipo de laptop que más margen deja.
      const gpuBonus = gpuScoreBonus(gpuOf(listing), config.gpuPriority);
      // Por encima del tope general ($200) el factor de precio ya está en 0 y
      // no restaba más: una P15v con P620 a $299 sacaba 95, igual que a $199.
      // Ahora cada pocos dólares de más resta un punto, hasta un máximo.
      const over = config.overBudgetPenalty;
      const modelStart = modelStarts.find((m) => m.re.test(listing.title))?.startUsd ?? 0;
      const overStart = Math.max(ctx.maxPriceUsd, over?.startUsd ?? 0, modelStart);
      const overPoints =
        over && listing.price != null && listing.price > overStart
          ? Math.min(over.maxPoints, (listing.price - overStart) / over.usdPerPoint)
          : 0;
      const score = Math.min(
        100,
        Math.max(0, Math.round(weighted * 100 - overPoints) - penaltyPoints(penalties, listing) + gpuBonus),
      );

      // Una subasta nunca es "ofertaza": el precio que vemos es la puja actual,
      // no lo que vas a terminar pagando, así que no hay forma de afirmar que
      // sea una ganga. El puntaje se calcula igual para poder ordenarlas.
      const isAuction = listing.buyingOptions.includes("AUCTION");
      // Por puntaje, o por muy barato con 16GB o más: "barato" a secas dejaba
      // pasar de ofertaza equipos flojos, pero 16GB a $130 es ofertaza aunque
      // el puntaje quede en 70.
      const cheap = config.cheapGreatDeal;
      const isCheapGreat =
        listing.price != null &&
        listing.price <= cheap.maxPriceUsd &&
        score >= cheap.minScore &&
        extractRamGb(`${listing.title} ${listing.descriptionText}`) >= cheap.minRamGb;
      const isGreatDeal = !isAuction && (score >= config.greatDealMinScore || isCheapGreat);

      return { score, isGreatDeal };
    },
  };
}
