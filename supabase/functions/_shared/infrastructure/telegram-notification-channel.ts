import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { EvaluatedDeal, NotificationChannel } from "../domain/types.ts";
import { chipsText, labelDeal, PLAIN_HEADLINE } from "../domain/deal-labels.ts";
import { needsBatteryGradeReview } from "../domain/hardware-signals.ts";
import { profitOf } from "../domain/resale-estimate.ts";
import { saleReferenceOf, thinkPadSeriesOf } from "../domain/thinkpad-series.ts";
import { DEFAULT_SEARCH_CONFIG } from "../domain/default-config.ts";
import { getApprovedChatIds } from "./telegram-recipients.ts";
import { dealKeyboard, recordAlertMessages } from "./telegram-deal-reactions.ts";

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Mismo envío que el puntaje; el dólar del día llega de afuera (exchange-rate.ts).
const resaleCosts = (usdToPen: number) => ({
  freightUsd: DEFAULT_SEARCH_CONFIG.shippingUsd,
  usdToPen,
});

const pen = (n: number) => `S/ ${n.toLocaleString("es-PE")}`;

/**
 * "📊 Serie T · Estándar Corporativo — venta aprox. S/ 1,490 → ganancia aprox.
 * S/ 628 (vendiste T14 Gen 2i a S/ 1,500)". La venta y la ganancia son las del
 * puntaje (domain/resale-estimate.ts). En una subasta no hay ganancia que
 * decir: el precio es la puja del momento.
 */
export function profitLine(
  deal: Pick<EvaluatedDeal, "title" | "price" | "salePen" | "isAuction">,
  usdToPen: number,
): string | null {
  const series = thinkPadSeriesOf(deal.title);
  const reference = saleReferenceOf(deal.title);
  const name = series ? `Serie ${series.series} · ${series.hook}` : reference?.label;
  const profit = deal.salePen == null || deal.isAuction ? null : profitOf(deal.salePen, deal.price, resaleCosts(usdToPen));
  const parts = [
    name ? escapeHtml(name) : null,
    deal.salePen == null
      ? null
      : `venta aprox. ${pen(deal.salePen)}${profit == null ? "" : ` → ganancia aprox. <b>${pen(profit)}</b>`}`,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return `📊 ${parts.join(" — ")}${reference ? ` (vendiste ${escapeHtml(reference.sales)})` : ""}`;
}

/** Para el resumen: "Serie T · gana S/ 598". */
function profitTag(deal: EvaluatedDeal, usdToPen: number): string | null {
  const series = thinkPadSeriesOf(deal.title);
  const profit = deal.salePen == null || deal.isAuction ? null : profitOf(deal.salePen, deal.price, resaleCosts(usdToPen));
  return [series ? `Serie ${series.series}` : null, profit == null ? null : `gana ${pen(profit)}`].filter(Boolean).join(" · ") || null;
}

export function formatMessage(deal: EvaluatedDeal, usdToPen: number): string {
  // Los nombres y su jerarquía viven en domain/deal-labels.ts: el encabezado es
  // la etiqueta de más peso y el resto (GPU, 2 en 1, CPU prioritaria...) va
  // como chips, para que una urgente con GPU diga las dos cosas.
  const { headline: top, chips } = labelDeal(deal);
  const header = top
    ? top.id === "urgent"
      ? `${top.emoji} <b>${top.headline}</b> ${top.emoji}`
      : `${top.emoji} <b>${top.headline}</b>`
    : `${PLAIN_HEADLINE.emoji} <b>${PLAIN_HEADLINE.headline}</b>`;
  const auctionTag = deal.isAuction ? ` · ${timeLeft(deal.endDate)}` : "";
  const missing: string[] = [];
  if (!deal.hasDescription) missing.push("sin descripción");
  if (!deal.hasBatteryInfo) missing.push("sin dato de batería");
  if (needsBatteryGradeReview(deal.batteryGrade)) missing.push(`batería grado ${deal.batteryGrade}`);

  const lines = [
    `${header} — ${deal.cpuMatch} (puntaje ${deal.score ?? "?"}/100)${auctionTag}`,
    ...(chips.length > 0 ? [chipsText(chips)] : []),
    ``,
    `<b>${escapeHtml(deal.title)}</b>`,
    `💵 ${deal.price ?? "?"} ${deal.currency}${deal.isAuction ? " (precio actual, no final)" : ""}${deal.condition ? ` · ${escapeHtml(deal.condition)}` : ""}`,
  ];
  const profit = profitLine(deal, usdToPen);
  if (profit) lines.push(profit);

  if (missing.length > 0) {
    lines.push(`⚠️ ${missing.join(" · ")} — revisar la publicación antes de comprar`);
  }
  // Gráfica dedicada: es para quien hace AutoCAD, render o video, y lo que más
  // margen deja. Va como línea propia para que se vea sin abrir el link.
  if (deal.gpu) {
    lines.push(`🎮 GPU dedicada: ${escapeHtml(deal.gpu)}${deal.isGpuDesign ? " — equipo para diseño / AutoCAD" : ""}`);
    if (deal.isGpuSpecial) lines.push("🎮 ESPECIAL GPU: gráfica de diseño (P620 o mejor), carril aparte hasta $500");
  }
  // Grieta o golpe que no descarta: lo que dijo el vendedor, para mirar las fotos.
  if (deal.cosmeticNote) {
    lines.push(`🔍 Revisar fotos — el vendedor dice: «${escapeHtml(deal.cosmeticNote)}»`);
  }

  lines.push(``, deal.url);
  return lines.join("\n");
}

const DIGEST_MAX_ITEMS = 12;

/** Cuánto falta para el cierre, para que se pueda decidir sin abrir el link. */
function timeLeft(endDate: string | null): string {
  if (!endDate) return "cierre desconocido";
  const minutes = Math.floor((new Date(endDate).getTime() - Date.now()) / 60_000);
  if (minutes <= 0) return "cerrada";
  const hours = Math.floor(minutes / 60);
  if (hours < 1) return `cierra en ${minutes} min`;
  return `cierra en ${hours}h ${minutes % 60}m`;
}

/**
 * Cada línea del resumen tiene que poder accionarse sola: precio, equipo y un
 * link directo a la publicación. Un listado de precios sueltos sin título ni
 * link no sirve para decidir nada.
 */
function formatDigest(deals: EvaluatedDeal[], usdToPen: number): string {
  const shown = deals.slice(0, DIGEST_MAX_ITEMS);
  const lines = [`📋 <b>${deals.length} oferta(s) más</b> en esta pasada`, ``];

  for (const deal of shown) {
    const title = deal.title.length > 58 ? `${deal.title.slice(0, 57)}…` : deal.title;
    const { headline, chips } = labelDeal(deal);
    const tags = [chipsText([...(headline ? [headline] : []), ...chips]), deal.cpuMatch, profitTag(deal, usdToPen)]
      .filter(Boolean)
      .join(" · ");
    lines.push(
      `<b>$${deal.price ?? "?"}</b> · ${tags} · ${deal.score ?? "?"}/100`,
      `<a href="${deal.url}">${escapeHtml(title)}</a>`,
      ``,
    );
  }

  if (deals.length > shown.length) {
    lines.push(`…y ${deals.length - shown.length} más en el dashboard`);
  }

  return lines.join("\n");
}

/** Canal de notificación por Telegram. Implementá otro NotificationChannel (push, WhatsApp) sin tocar esto. */
/**
 * Bot aparte (estaciones de trabajo): otro token y destinatarios fijos de una
 * secret, sin botones (el webhook de reacciones es del bot principal). Si no
 * está configurado, hunt-deals no lo crea y no se avisa nada por acá.
 */
export class TelegramSimpleChannel implements NotificationChannel {
  constructor(
    private readonly token: string,
    private readonly chatIds: string[],
    private readonly header: string,
    private readonly usdToPen: number,
  ) {}

  async notify(deal: EvaluatedDeal): Promise<void> {
    await this.send(`${this.header}\n${formatMessage(deal, this.usdToPen)}`);
  }

  async notifyDigest(deals: EvaluatedDeal[]): Promise<void> {
    await this.send(formatDigest(deals, this.usdToPen));
  }

  private async send(text: string): Promise<void> {
    const results = await Promise.allSettled(
      this.chatIds.map(async (chatId) => {
        const res = await fetch(`https://api.telegram.org/bot${this.token}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, text, parse_mode: "HTML" }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
      }),
    );
    const failed = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    for (const f of failed) console.error("Telegram (bot aparte):", f.reason);
    if (failed.length === results.length) throw new Error("El bot aparte no le pudo avisar a nadie.");
  }
}

export class TelegramNotificationChannel implements NotificationChannel {
  constructor(
    private readonly supabase: SupabaseClient,
    private readonly usdToPen: number,
  ) {}

  /**
   * La alerta va con los botones "🛒 La compro" / "👎 Paso", y se guarda qué
   * mensaje le llegó a cada uno: cuando alguien toca un botón, telegram-webhook
   * edita la alerta en el chat de todos.
   */
  async notify(deal: EvaluatedDeal): Promise<void> {
    const text = formatMessage(deal, this.usdToPen);
    const sent = await this.send(text, false, dealKeyboard(deal.itemId));
    await recordAlertMessages(this.supabase, deal.itemId, text, sent);
  }

  async notifyDigest(deals: EvaluatedDeal[]): Promise<void> {
    await this.send(formatDigest(deals, this.usdToPen), true);
  }

  /**
   * Los destinatarios salen de telegram_recipients (aprobados vía el bot,
   * ver telegram-webhook), no de una lista fija en la secret. Cada
   * destinatario es independiente: si a alguien le rebota (bloqueó el bot,
   * chat borrado), eso no le impide recibir el aviso al resto ni hace que se
   * reintente y les llegue duplicado en la próxima corrida. Solo se lanza si
   * a NINGÚN destinatario le llegó, que es el caso real de "esto no se avisó".
   */
  private async send(
    text: string,
    disablePreview: boolean,
    replyMarkup?: ReturnType<typeof dealKeyboard>,
  ): Promise<{ chatId: string; messageId: number }[]> {
    const token = Deno.env.get("TELEGRAM_BOT_TOKEN");
    const chatIds = await getApprovedChatIds(this.supabase);

    if (!token || chatIds.length === 0) {
      console.warn("TELEGRAM_BOT_TOKEN sin configurar o ningún destinatario aprobado, se omite notificación.");
      return [];
    }

    const results = await Promise.allSettled(
      chatIds.map((chatId) => this.sendTo(token, chatId, text, disablePreview, replyMarkup)),
    );

    const failures = results
      .map((r, i) => ({ r, chatId: chatIds[i] }))
      .filter((x): x is { r: PromiseRejectedResult; chatId: string } => x.r.status === "rejected");
    for (const { r, chatId } of failures) {
      console.error(`Telegram: no le llegó a ${chatId}:`, r.reason);
    }

    if (failures.length === results.length) {
      throw new Error(`Telegram sendMessage falló para los ${results.length} destinatario(s).`);
    }

    return results
      .map((r, i) => (r.status === "fulfilled" ? { chatId: chatIds[i], messageId: r.value } : null))
      .filter((x): x is { chatId: string; messageId: number } => x !== null);
  }

  /** Devuelve el id del mensaje enviado, para poder editarlo después. */
  private async sendTo(
    token: string,
    chatId: string,
    text: string,
    disablePreview: boolean,
    replyMarkup?: ReturnType<typeof dealKeyboard>,
  ): Promise<number> {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: disablePreview,
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      }),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${await res.text()}`);
    }
    const json = (await res.json()) as { result?: { message_id?: number } };
    return json.result?.message_id ?? 0;
  }
}
