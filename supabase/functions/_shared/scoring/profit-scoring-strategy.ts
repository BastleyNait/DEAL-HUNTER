import type { ListingDetail, ScoringContext, ScoringResult, ScoringStrategy, SearchConfig } from "../domain/types.ts";
import { createScorePenalties, penaltyPoints } from "./penalties.ts";
import { extractRamGb } from "../domain/hardware-signals.ts";
import { isGpuSpecial } from "../domain/gpu-special.ts";
import { AUCTION_ASSUMED_MARGIN, estimateSalePen, isResaleCredible, profitOf, profitScore } from "../domain/resale-estimate.ts";

/** Tope si no se sabe bien qué es (isResaleCredible): se ve en la lista, no se avisa. */
const UNVERIFIED_MAX_SCORE = 50;

/**
 * El puntaje sale de la ganancia estimada en soles (pedido del dueño, dic
 * 2026): una ZBook Fury a $480 que deja S/ 1.700 saca 100, y una ThinkBook a
 * $200 con la batería muerta que deja S/ 360, 60. Antes sumaba CPU, disco y
 * estado con pesos fijos y el precio pesaba 10%.
 *
 * CPU, RAM, disco, gráfica, línea, batería y estado ya están en el precio de
 * venta estimado (domain/resale-estimate.ts). Las penalizaciones de la config
 * (Dell, daño declarado, componente con falla, cargador) siguen aparte.
 */
export function createProfitScoringStrategy(config: SearchConfig): ScoringStrategy {
  const penalties = createScorePenalties(config.scorePenalties);
  const over = config.overBudgetPenalty;
  const modelStarts = (over?.modelStarts ?? []).map((m) => ({ re: new RegExp(m.pattern, m.flags), startUsd: m.startUsd }));
  const overPoints = (listing: ListingDetail): number => {
    if (!over || listing.price == null || listing.price <= over.startUsd) return 0;
    const start = modelStarts.find((m) => m.re.test(listing.title))?.startUsd ?? over.startUsd;
    if (listing.price <= start || isGpuSpecial(listing, config)) return 0;
    return Math.min(over.maxPoints, (listing.price - start) / over.usdPerPoint);
  };
  const costs = { freightUsd: config.publishMarkupFlatUsd, usdToPen: config.publishUsdToPenRate };

  return {
    score(listing: ListingDetail, ctx: ScoringContext): ScoringResult {
      const isAuction = listing.buyingOptions.includes("AUCTION");
      const salePen = estimateSalePen(listing, ctx.cpuLabel);
      const profitPen = profitOf(salePen, listing.price, costs) ?? 0;
      const expected = isAuction ? Math.min(profitPen, salePen * AUCTION_ASSUMED_MARGIN) : profitPen;
      const points = Math.round(profitScore(expected) - overPoints(listing)) - penaltyPoints(penalties, listing);
      const score = Math.min(isResaleCredible(listing) ? 100 : UNVERIFIED_MAX_SCORE, Math.max(0, points));

      // Una subasta nunca es "ofertaza": el precio que vemos es la puja actual,
      // no lo que vas a terminar pagando.
      // Por puntaje, o por muy barato con 16GB o más.
      const cheap = config.cheapGreatDeal;
      const isCheapGreat =
        listing.price != null &&
        listing.price <= cheap.maxPriceUsd &&
        score >= cheap.minScore &&
        extractRamGb(`${listing.title} ${listing.descriptionText}`) >= cheap.minRamGb;
      const isGreatDeal = !isAuction && (score >= config.greatDealMinScore || isCheapGreat);

      return { score, isGreatDeal, salePen };
    },
  };
}
