import { createClient } from "npm:@supabase/supabase-js@2";
import { PublishService } from "../_shared/application/publish-service.ts";
import { EbayTokenStore } from "../_shared/infrastructure/ebay-token-store.ts";
import { EbayMarketplaceClient } from "../_shared/infrastructure/ebay-marketplace-client.ts";
import { SupabaseConfigProvider } from "../_shared/infrastructure/supabase-config-provider.ts";
import { SupabasePublicationRepository } from "../_shared/infrastructure/supabase-publication-repository.ts";
import { RevoltStorePublishTarget } from "../_shared/infrastructure/revolt-store-publish-target.ts";
import type { PublicationRepository, StorePublishTarget } from "../_shared/domain/types.ts";
import { legacyIdFromUrl, recordPurchase } from "../_shared/infrastructure/purchases.ts";
import {
  isRichDescription,
  marketingTextToHtml,
  marketplaceTitle,
  storeDescriptionToText,
  withStoreLink,
} from "../_shared/domain/marketplace-text.ts";
import { facebookDescription, facebookTitle } from "../_shared/domain/listing-title.ts";

// Se llama desde el navegador (el dashboard, sin login), a diferencia de
// hunt-deals que solo lo llama el cron. Por eso lleva CORS y un secreto propio
// (PUBLISH_TOKEN) en vez de CRON_SECRET: publicar es una acción que dispara
// una persona a propósito, no algo que corre solo.
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-publish-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: CORS_HEADERS });
}

// resolve() nunca los llama (no toca la tienda ni escribe nada) — están acá
// solo para satisfacer el constructor de PublishService sin pedir las
// credenciales de REVOLT-LAP antes de tiempo. Si algo los llamara igual, que
// truene fuerte en vez de fallar en silencio.
const NULL_STORE_TARGET: StorePublishTarget = {
  publish() {
    throw new Error("StorePublishTarget no disponible en modo resolve.");
  },
};
const NULL_PUBLICATION_REPOSITORY: PublicationRepository = {
  findStatuses() {
    throw new Error("PublicationRepository no disponible en modo resolve.");
  },
  save() {
    throw new Error("PublicationRepository no disponible en modo resolve.");
  },
  queueForFacebook() {
    throw new Error("PublicationRepository no disponible en modo resolve.");
  },
};

/**
 * El publicador manda su propia key (la de su .env), que puede no ser
 * idéntica a la que ve esta función (key legacy vs. nueva del mismo
 * proyecto). En vez de comparar strings, se la usa: publications no tiene
 * policies para anon, así que solo una service role válida de este proyecto
 * puede leer esa fila.
 */
async function canReadPublication(req: Request, itemId: unknown): Promise<boolean> {
  // supabase-js 2.1xx manda las keys nuevas (sb_secret_...) solo en `apikey`,
  // sin Authorization: sin este fallback el publicador recibía Unauthorized.
  const key =
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || req.headers.get("apikey") || "";
  if (!key || typeof itemId !== "string" || !itemId) return false;
  const { data, error } = await createClient(Deno.env.get("SUPABASE_URL")!, key, {
    auth: { persistSession: false },
  })
    .from("publications")
    .select("item_id")
    .eq("item_id", itemId)
    .maybeSingle();
  return !error && !!data;
}

async function canReadFlyer(req: Request, id: unknown): Promise<boolean> {
  const key =
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || req.headers.get("apikey") || "";
  if (!key || typeof id !== "string" || !id) return false;
  const { data, error } = await createClient(Deno.env.get("SUPABASE_URL")!, key, {
    auth: { persistSession: false },
  })
    .from("flyers")
    .select("id")
    .eq("id", id)
    .maybeSingle();
  return !error && !!data;
}

// Composition root: arma eBay + Supabase + REVOLT-LAP y los inyecta en
// PublishService. Un canal nuevo (Facebook vía el worker local, o cualquier
// otro) no toca este archivo salvo para cablear un StorePublishTarget más.
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS_HEADERS });

  let body: { action?: string; [key: string]: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Body inválido, se espera JSON." }, 400);
  }

  // El dashboard se identifica con PUBLISH_TOKEN. El publicador de Facebook
  // (tu PC) ya tiene una service role para leer la cola, así que con esa
  // misma puede pedir el texto fresco de la tienda — y solo eso.
  const publishToken = Deno.env.get("PUBLISH_TOKEN");
  const fromDashboard = !!publishToken && req.headers.get("x-publish-token") === publishToken;
  // El recortador (tu PC, service role) puede reemplazar en la tienda el flyer
  // que acaba de recortar: solo la service role puede leer la tabla flyers.
  const fromStudio = body.action === "flyer-set-cover" && (await canReadFlyer(req, body.id));
  if (!fromDashboard && !fromStudio && !(body.action === "facebook-sync" && (await canReadPublication(req, body.itemId)))) {
    return json({ error: "Unauthorized" }, 401);
  }

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // resolve() solo lee de eBay: no necesita las credenciales de la tienda, así
  // que no se le exigen. Se piden recién para publish(), que es quien las usa.
  if (body.action === "resolve") {
    const service = new PublishService(
      new SupabaseConfigProvider(supabase),
      new EbayMarketplaceClient(new EbayTokenStore(supabase)),
      NULL_STORE_TARGET,
      NULL_PUBLICATION_REPOSITORY,
    );
    try {
      return json({ data: await service.resolve(String(body.url ?? "")) });
    } catch (err) {
      console.error(err);
      return json({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
  }

  // Cola de "compradas por publicar" (tabla purchases). Agregar y quitar solo
  // tocan la tabla; el borrador sí lee eBay, pero de a un ítem y solo la
  // primera vez: después sale del caché (purchases.draft).
  if (body.action === "purchase-add") {
    try {
      const url = String(body.url ?? "");
      const legacyId = legacyIdFromUrl(url);
      if (!legacyId) return json({ error: "No es un link de eBay con /itm/<número>." }, 400);
      await recordPurchase(supabase, { itemId: `v1|${legacyId}|0`, url, source: "manual" });
      return json({ data: { legacyId } });
    } catch (err) {
      console.error(err);
      return json({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
  }

  if (body.action === "purchase-dismiss") {
    const { error } = await supabase
      .from("purchases")
      .update({ dismissed_at: new Date().toISOString() })
      .eq("legacy_id", String(body.legacyId ?? ""));
    return error ? json({ error: error.message }, 500) : json({ data: { ok: true } });
  }

  if (body.action === "purchase-draft") {
    try {
      const legacyId = String(body.legacyId ?? "");
      const { data: purchase, error } = await supabase
        .from("purchases")
        .select("url, draft")
        .eq("legacy_id", legacyId)
        .maybeSingle();
      if (error || !purchase) return json({ error: "Esa compra no está en la cola." }, 404);
      if (purchase.draft && !body.refresh) return json({ data: purchase.draft, cached: true });

      const service = new PublishService(
        new SupabaseConfigProvider(supabase),
        new EbayMarketplaceClient(new EbayTokenStore(supabase)),
        NULL_STORE_TARGET,
        NULL_PUBLICATION_REPOSITORY,
      );
      const draft = await service.resolve(purchase.url);
      await supabase
        .from("purchases")
        .update({ draft, draft_at: new Date().toISOString(), item_id: draft.itemId })
        .eq("legacy_id", legacyId);
      return json({ data: draft, cached: false });
    } catch (err) {
      console.error(err);
      return json({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
  }

  // Encolar para Facebook solo toca la tabla publications: no necesita
  // eBay ni las credenciales de la tienda, así que tampoco se las exige.
  // Interruptor "Auto-publicar" del panel de Facebook: el publicador lo lee
  // antes de cada aviso y, si está encendido, publica sin esperar el click.
  if (body.action === "facebook-auto") {
    if (typeof body.enabled !== "boolean") return json({ error: "Falta enabled (true/false)." }, 400);
    const { error } = await supabase.from("publisher_status").upsert({ id: 1, auto_publish: body.enabled });
    if (error) return json({ error: error.message }, 500);
    return json({ data: { autoPublish: body.enabled } });
  }

  // Interruptor "Varias ciudades": apagado (por defecto) el publicador usa
  // solo la ciudad principal (Arequipa); encendido, también las demás.
  if (body.action === "facebook-multi") {
    if (typeof body.enabled !== "boolean") return json({ error: "Falta enabled (true/false)." }, 400);
    const { error } = await supabase.from("publisher_status").upsert({ id: 1, multi_location: body.enabled });
    if (error) return json({ error: error.message }, 500);
    return json({ data: { multiLocation: body.enabled } });
  }

  // Prueba del bot de estaciones de trabajo: manda un mensaje de prueba a cada
  // chat configurado y devuelve qué contestó Telegram (sin exponer el token).
  if (body.action === "workstation-bot-test") {
    const token = Deno.env.get("TELEGRAM_WORKSTATION_BOT_TOKEN");
    const chatIds = (Deno.env.get("TELEGRAM_WORKSTATION_CHAT_IDS") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    if (!token || chatIds.length === 0) return json({ data: { configured: false } });
    const me = await fetch(`https://api.telegram.org/bot${token}/getMe`).then((r) => r.json()).catch((e) => ({ error: String(e) }));
    const sends = await Promise.all(
      chatIds.map(async (chatId) => {
        const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, text: "🖥️ Prueba del bot de estaciones de trabajo: si ves esto, los avisos llegan." }),
        });
        const out = await res.json().catch(() => null);
        return { chat: `…${chatId.slice(-4)}`, ok: res.ok, description: out?.description ?? null };
      }),
    );
    return json({ data: { configured: true, bot: me?.result?.username ?? null, getMeOk: me?.ok ?? false, sends } });
  }

  // Reenvía al bot de estaciones publicaciones ya guardadas (por ejemplo, las
  // que calificaron cuando el bot todavía no las tomaba). Solo ids de
  // seen_listings: el texto se arma acá, no viene del pedido.
  if (body.action === "workstation-send") {
    const token = Deno.env.get("TELEGRAM_WORKSTATION_BOT_TOKEN");
    const chatIds = (Deno.env.get("TELEGRAM_WORKSTATION_CHAT_IDS") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const ids = Array.isArray(body.itemIds) ? body.itemIds.map(String).slice(0, 30) : [];
    if (!token || chatIds.length === 0 || ids.length === 0) return json({ error: "Sin bot o sin ids." }, 400);
    const { data: rows, error } = await supabase
      .from("seen_listings")
      .select("item_id, title, price, cpu_match, gpu, url, cosmetic_note, seller_feedback_score, seller_feedback_percentage")
      .in("item_id", ids);
    if (error) return json({ error: error.message }, 500);
    const byId = new Map((rows ?? []).map((r) => [r.item_id, r]));
    const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    let sent = 0;
    for (const id of ids) {
      const r = byId.get(id);
      if (!r) continue;
      const lines = [
        "🖥️ <b>ESTACIÓN DE TRABAJO</b>",
        `<b>${esc(r.title)}</b>`,
        `💵 $${r.price} · ${esc(r.cpu_match ?? "")}${r.gpu ? ` · 🎮 ${esc(r.gpu)}` : ""}`,
        r.cosmetic_note ? `🔍 ${esc(String(r.cosmetic_note).slice(0, 160))}` : null,
        `👤 ${r.seller_feedback_score ?? "?"} ventas · ${r.seller_feedback_percentage ?? "?"}%`,
        r.url,
      ].filter(Boolean);
      for (const chatId of chatIds) {
        const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, text: lines.join("\n"), parse_mode: "HTML" }),
        });
        if (res.ok) sent++;
        else console.error("workstation-send:", await res.text());
      }
    }
    if (sent > 0) await supabase.from("seen_listings").update({ notified_at: new Date().toISOString() }).in("item_id", ids);
    return json({ data: { sent } });
  }

  if (body.action === "facebook-queue") {
    try {
      const ids = Array.isArray(body.itemIds) ? body.itemIds.map(String) : undefined;
      const queued = await new SupabasePublicationRepository(supabase).queueForFacebook(ids);
      return json({ data: { queued } });
    } catch (err) {
      console.error(err);
      return json({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
  }

  // ---- Cola de Facebook editable: ver, editar, sacar de la cola y borrar. ----
  if (body.action === "facebook-job-get") {
    const { data, error } = await supabase
      .from("publications")
      .select(
        "item_id, title, description, price_pen, image_urls, facebook_status, facebook_error, facebook_posted_locations, facebook_custom, store_product_id, store_slug",
      )
      .eq("item_id", String(body.itemId ?? ""))
      .maybeSingle();
    if (error) return json({ error: error.message }, 500);
    if (!data) return json({ error: "Esa publicación no existe." }, 404);
    return json({ data });
  }

  // Guarda lo editado a mano. Queda marcado como propio: antes de publicar ya
  // no se reemplaza con lo de la tienda (facebook-sync lo respeta).
  if (body.action === "facebook-job-save") {
    const patch: Record<string, unknown> = { facebook_custom: true };
    if (typeof body.title === "string") {
      const title = body.title.trim();
      if (!title) return json({ error: "El título no puede quedar vacío." }, 400);
      patch.title = title.slice(0, 99);
    }
    if (typeof body.description === "string") patch.description = body.description.trim().slice(0, 9000);
    if (body.pricePen !== undefined) {
      const price = Number(body.pricePen);
      if (!Number.isFinite(price) || price <= 0) return json({ error: "Precio inválido." }, 400);
      patch.price_pen = Math.round(price);
    }
    if (Array.isArray(body.imageUrls)) {
      const urls = body.imageUrls.map(String).filter((u: string) => /^https:\/\//.test(u));
      if (urls.length === 0) return json({ error: "Tiene que quedar al menos una foto." }, 400);
      patch.image_urls = urls;
    }
    const allowed = ["none", "queued", "posted", "skipped", "failed"];
    if (typeof body.status === "string") {
      if (!allowed.includes(body.status)) return json({ error: "Estado inválido." }, 400);
      patch.facebook_status = body.status;
      if (body.status === "queued") patch.facebook_error = null;
    }
    const { error } = await supabase.from("publications").update(patch).eq("item_id", String(body.itemId ?? ""));
    return error ? json({ error: error.message }, 500) : json({ data: { ok: true } });
  }

  // Vuelve a tomar título, texto, precio y fotos de la tienda (deshace lo editado).
  if (body.action === "facebook-job-reset") {
    const { error } = await supabase
      .from("publications")
      .update({ facebook_custom: false })
      .eq("item_id", String(body.itemId ?? ""));
    return error ? json({ error: error.message }, 500) : json({ data: { ok: true } });
  }

  // Saca de la cola sin borrar nada (queda "sin publicar en Facebook").
  if (body.action === "facebook-job-unqueue") {
    const { error } = await supabase
      .from("publications")
      .update({ facebook_status: "none", facebook_error: null })
      .eq("item_id", String(body.itemId ?? ""))
      .in("facebook_status", ["queued", "failed", "skipped"]);
    return error ? json({ error: error.message }, 500) : json({ data: { ok: true } });
  }

  // Borra el registro de la publicación (la laptop de la tienda no se toca;
  // si se vuelve a encolar se crea de nuevo desde la tienda).
  if (body.action === "facebook-job-delete") {
    const { error } = await supabase.from("publications").delete().eq("item_id", String(body.itemId ?? ""));
    return error ? json({ error: error.message }, 500) : json({ data: { ok: true } });
  }

  // ---- Flyers: el recortador local (DEAL-STUDIO) toma de la cola los que
  // están 'queued'; el dashboard arma la imagen con DEAL-WEB /api/flyer. ----
  if (body.action === "flyer-list") {
    const { data, error } = await supabase
      .from("flyers")
      .select(
        "id, product_id, source_url, specs, status, cutout_url, cutout_plain_url, cutout_note, error, created_at, updated_at, cover_url, cover_product_id, cover_specs",
      )
      .order("created_at", { ascending: false })
      .limit(40);
    return error ? json({ error: error.message }, 500) : json({ data });
  }

  if (body.action === "flyer-create") {
    const sourceUrl = String(body.sourceUrl ?? "");
    if (!/^https:\/\//.test(sourceUrl)) return json({ error: "Falta la foto (sourceUrl https)." }, 400);
    const { data, error } = await supabase
      .from("flyers")
      .insert({
        product_id: typeof body.productId === "string" ? body.productId : null,
        source_url: sourceUrl,
        specs: body.specs && typeof body.specs === "object" ? body.specs : {},
      })
      .select("id")
      .single();
    return error ? json({ error: error.message }, 500) : json({ data });
  }

  // Guarda las specs editadas (el recorte no cambia).
  if (body.action === "flyer-save") {
    if (!body.specs || typeof body.specs !== "object") return json({ error: "Faltan specs." }, 400);
    const { error } = await supabase.from("flyers").update({ specs: body.specs }).eq("id", String(body.id ?? ""));
    return error ? json({ error: error.message }, 500) : json({ data: { ok: true } });
  }

  // Vuelve a recortar (falló, o se quiere otra pasada).
  if (body.action === "flyer-retry") {
    const { error } = await supabase
      .from("flyers")
      .update({ status: "queued", error: null })
      .eq("id", String(body.id ?? ""))
      .neq("status", "cutting");
    return error ? json({ error: error.message }, 500) : json({ data: { ok: true } });
  }

  if (body.action === "flyer-delete") {
    const { error } = await supabase.from("flyers").delete().eq("id", String(body.id ?? ""));
    return error ? json({ error: error.message }, 500) : json({ data: { ok: true } });
  }

  // Subir una foto propia desde el dashboard: URL firmada para un solo PUT.
  if (body.action === "flyer-upload") {
    const ext = ({ "image/png": "png", "image/webp": "webp" } as Record<string, string>)[String(body.contentType)] ?? "jpg";
    const path = `sources/${crypto.randomUUID()}.${ext}`;
    const { data, error } = await supabase.storage.from("flyers").createSignedUploadUrl(path);
    if (error || !data) return json({ error: error?.message ?? "No se pudo crear la subida." }, 500);
    const publicUrl = supabase.storage.from("flyers").getPublicUrl(path).data.publicUrl;
    return json({ data: { uploadUrl: data.signedUrl, publicUrl } });
  }

  const storeBaseUrl = Deno.env.get("REVOLT_STORE_BASE_URL");
  const storeAdminPassword = Deno.env.get("REVOLT_STORE_ADMIN_PASSWORD");
  if (!storeBaseUrl || !storeAdminPassword) {
    return json({ error: "Faltan REVOLT_STORE_BASE_URL / REVOLT_STORE_ADMIN_PASSWORD en las secrets." }, 500);
  }

  // Catálogo de la tienda para el panel de Facebook del dashboard: todas las
  // laptops de revolt-laptops.com, con foto y precio, para poder distinguirlas.
  // Se lee de la tienda en cada apertura del panel (no se cachea), así que
  // refleja lo último que se editó en /admin.
  if (body.action === "store-catalog") {
    try {
      const products = await new RevoltStorePublishTarget(storeBaseUrl, storeAdminPassword).listProducts();
      return json({
        data: products.map((p) => ({
          productId: p.id,
          slug: p.slug,
          name: p.name,
          price: Number(p.price),
          currency: p.currency,
          image: p.images?.[0] ?? null,
          photos: p.images?.length ?? 0,
          stock: p.stock ?? 0,
          brand: p.brand ?? null,
          processor: p.processor ?? null,
          ram: p.ram ?? null,
          storage: p.storage ?? null,
          isActive: p.isActive !== false,
          inTransit: (p.badges ?? []).some((b) => b.trim().toUpperCase() === "EN CAMINO"),
        })),
      });
    } catch (err) {
      console.error(err);
      return json({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
  }

  // Datos de una laptop de la tienda para armar su flyer: fotos y specs.
  if (body.action === "flyer-source") {
    try {
      const store = new RevoltStorePublishTarget(storeBaseUrl, storeAdminPassword);
      const p = await store.fetchProduct(String(body.productId ?? ""));
      if (!p) return json({ error: "Esa laptop ya no está en la tienda." }, 404);
      const gpu = (p.specs ?? []).find((s) => /gpu|gr[aá]fica|video/i.test(s.label))?.value ?? null;
      return json({
        data: {
          productId: p.id,
          name: p.name,
          brand: p.brand ?? null,
          processor: p.processor ?? null,
          ram: p.ram ?? null,
          storage: p.storage ?? null,
          display: p.display ?? null,
          batteryHealth: p.batteryHealth ?? null,
          gpu,
          price: Number(p.price),
          currency: p.currency,
          images: p.images ?? [],
          descriptionText: storeDescriptionToText(p.description ?? "").slice(0, 1500),
        },
      });
    } catch (err) {
      console.error(err);
      return json({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
  }

  // Flyer en las fotos: se arma la imagen final en la nube (DEAL-WEB
  // /api/flyer), se sube a R2 por la tienda y queda ÚLTIMA en las fotos del
  // producto, como resumen. La primera es una foto real: en el celular un
  // flyer de portada se lee como publicidad y la gente lo salta. Facebook la
  // toma sola: el publicador relee las fotos de la tienda antes de postear.
  // Un flyer anterior de esa laptop (de este u otro flyer) se saca.
  // (Las acciones siguen llamándose "cover" por compatibilidad con la tabla.)
  if (body.action === "flyer-set-cover" || body.action === "flyer-remove-cover") {
    try {
      const { data: flyer, error } = await supabase
        .from("flyers")
        .select("id, product_id, specs, status, cutout_url, cutout_plain_url, cover_url, cover_product_id")
        .eq("id", String(body.id ?? ""))
        .maybeSingle();
      if (error || !flyer) return json({ error: "Ese flyer no existe." }, 404);
      const store = new RevoltStorePublishTarget(storeBaseUrl, storeAdminPassword);

      const syncPublication = async (productId: string, images: string[]) => {
        const { data: pubs } = await supabase
          .from("publications")
          .update({ image_urls: images })
          .eq("store_product_id", productId)
          .select("facebook_status");
        return (pubs ?? []).some((p) => p.facebook_status === "posted");
      };

      if (body.action === "flyer-remove-cover") {
        if (!flyer.cover_url || !flyer.cover_product_id) return json({ data: { ok: true } });
        const product = await store.fetchProduct(flyer.cover_product_id);
        if (product) {
          const images = product.images.filter((u) => u !== flyer.cover_url);
          await store.updateImages(product.id, images);
          await syncPublication(product.id, images);
        }
        await supabase
          .from("flyers")
          .update({ cover_url: null, cover_product_id: null, cover_specs: null, cover_set_at: null })
          .eq("id", flyer.id);
        return json({ data: { ok: true } });
      }

      const productId = String(body.productId ?? flyer.product_id ?? "");
      if (!productId) return json({ error: "Elige a qué laptop de la tienda va esta portada." }, 400);
      if (flyer.status !== "ready" || !flyer.cutout_url) return json({ error: "El recorte todavía no está listo." }, 400);
      const product = await store.fetchProduct(productId);
      if (!product) return json({ error: "Esa laptop ya no está en la tienda." }, 404);

      // La misma URL que usa el dashboard para la vista previa.
      const specs = Object.fromEntries(
        Object.entries((flyer.specs ?? {}) as Record<string, unknown>).filter(([, v]) => v !== "" && v != null && v !== false),
      );
      // Con la casilla "Fondo REVOLT en la pantalla" desmarcada va el recorte tal cual.
      const cutout = specs.plainScreen && flyer.cutout_plain_url ? flyer.cutout_plain_url : flyer.cutout_url;
      const d = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify({ s: specs, c: cutout }))))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
      const renderBase = (Deno.env.get("FLYER_RENDER_URL") ?? "https://deal-hunter-revolt.vercel.app").replace(/\/+$/, "");
      const rendered = await fetch(`${renderBase}/api/flyer?d=${d}`);
      if (!rendered.ok) return json({ error: `No se pudo armar el flyer: ${await rendered.text()}` }, 502);
      const png = new Uint8Array(await rendered.arrayBuffer());
      const coverUrl = await store.uploadImage(png, `flyer-${product.slug.slice(0, 40)}.png`, "image/png");

      // Portadas anteriores de este producto (de este u otro flyer) salen.
      const { data: previous } = await supabase
        .from("flyers")
        .select("id, cover_url")
        .eq("cover_product_id", productId)
        .not("cover_url", "is", null);
      // En la tienda el flyer va primero (es lo que se ve en el catálogo); en
      // Facebook va segundo, después de una foto real.
      const old = new Set((previous ?? []).map((p) => p.cover_url as string));
      const real = product.images.filter((u) => !old.has(u));
      const images = [coverUrl, ...real];
      await store.updateImages(productId, images);
      const facebookPosted = await syncPublication(productId, flyerSecond(images, new Set([coverUrl])));

      const others = (previous ?? []).map((p) => p.id).filter((id) => id !== flyer.id);
      if (others.length) {
        await supabase
          .from("flyers")
          .update({ cover_url: null, cover_product_id: null, cover_specs: null, cover_set_at: null })
          .in("id", others);
      }
      await supabase
        .from("flyers")
        .update({
          product_id: flyer.product_id ?? productId,
          cover_url: coverUrl,
          cover_product_id: productId,
          cover_specs: flyer.specs,
          cover_set_at: new Date().toISOString(),
        })
        .eq("id", flyer.id);
      return json({ data: { coverUrl, slug: product.slug, facebookPosted } });
    } catch (err) {
      console.error(err);
      return json({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
  }

  // Encola para Facebook una laptop que está en la tienda aunque nunca haya
  // pasado por la Mesa de compra (la cargaste directo en /admin): se le crea
  // su fila en publications con id "revolt|<producto>" y, igual que las demás,
  // el publicador la rellena con lo que diga la tienda al momento de postear.
  if (body.action === "facebook-queue-store") {
    try {
      const productId = String(body.productId ?? "");
      const store = new RevoltStorePublishTarget(storeBaseUrl, storeAdminPassword);
      const product = await store.fetchProduct(productId);
      if (!product) return json({ error: "Esa laptop ya no está en la tienda." }, 404);

      const repository = new SupabasePublicationRepository(supabase);
      const { data: existing, error: findError } = await supabase
        .from("publications")
        .select("item_id")
        .eq("store_product_id", productId)
        .maybeSingle();
      if (findError) throw new Error(findError.message);

      let itemId = existing?.item_id as string | undefined;
      if (!itemId) {
        itemId = `revolt|${productId}`;
        const rate = 3.7;
        const pricePen = product.currency === "PEN" ? Number(product.price) : Number(product.price) * rate;
        const descriptionText = storeDescriptionToText(product.description);
        const { error: insertError } = await supabase.from("publications").insert({
          item_id: itemId,
          ebay_url: `${storeBaseUrl.replace(/\/$/, "")}/laptops/${product.slug}`,
          title: marketplaceTitle(facebookTitle({ ...product, descriptionText }) ?? product.name),
          description: facebookDescription(descriptionText || product.name),
          price_usd: Math.round((pricePen / rate) * 100) / 100,
          price_pen: pricePen,
          cost_usd: 0,
          currency: "USD",
          image_urls: product.images ?? [],
          store_product_id: productId,
          store_slug: product.slug,
          store_published_at: new Date().toISOString(),
          facebook_status: "none",
        });
        if (insertError) throw new Error(insertError.message);
      }

      const queued = await repository.queueForFacebook([itemId]);
      return json({ data: { queued, itemId } });
    } catch (err) {
      console.error(err);
      return json({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
  }

  // Justo antes de postear en Facebook, el publicador pide el producto tal
  // como quedó en REVOLT-LAP: lo que se corrigió en /admin (título, texto,
  // precio, orden de fotos) es lo que sale en Marketplace, no el borrador
  // que se mandó la primera vez. Se guarda también en publications, así la
  // cola del dashboard muestra el título vigente.
  if (body.action === "facebook-sync") {
    try {
      const itemId = String(body.itemId ?? "");
      const { data: row, error } = await supabase
        .from("publications")
        .select("store_product_id, description, facebook_custom")
        .eq("item_id", itemId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!row) return json({ error: "Esa publicación no existe." }, 404);
      // Editada a mano en la cola del dashboard: se publica tal cual quedó.
      if (row.facebook_custom) return json({ data: null });
      // Publicaciones viejas sin producto en la tienda: se postean como están.
      if (!row.store_product_id) return json({ data: null });

      const product = await new RevoltStorePublishTarget(storeBaseUrl, storeAdminPassword).fetchProduct(
        row.store_product_id,
      );
      if (!product) {
        return json({ error: "El producto ya no existe en revolt-laptops.com (¿lo borraste en /admin?)." }, 404);
      }

      // Un campo vacío en la tienda no deja el aviso sin texto ni sin fotos:
      // ahí se queda lo que ya estaba.
      const storeText = storeDescriptionToText(product.description);
      // El nombre de la tienda; si es el genérico viejo ("Laptop HP — …"), se
      // rearma con modelo y specs ("ThinkPad X1 Yoga i7 12va 16GB 512GB SSD").
      const title = marketplaceTitle(facebookTitle({ ...product, descriptionText: storeText }) ?? product.name);
      const fresh: Record<string, unknown> = { title, store_slug: product.slug };
      // Arriba, la boleta y los 6 meses de garantía (sin la línea de la
      // garantía con descuento, que es solo de la tienda); al final, el enlace
      // a la ficha (o a la tienda si sigue de borrador: la ficha de un producto
      // inactivo no se ve).
      const raw = storeText || String(row.description ?? "").trim();
      const description = raw ? facebookDescription(raw) : "";
      // REVOLT_STORE_BASE_URL es la URL interna de la API (vercel.app); el
      // cliente tiene que ver el dominio de la tienda.
      const base = (Deno.env.get("REVOLT_STORE_PUBLIC_URL") ?? "https://revolt-laptops.com").replace(/\/+$/, "");
      const pageUrl = product.isActive ? `${base}/laptops/${product.slug}` : base;
      if (description) fresh.description = withStoreLink(description, pageUrl);
      if (product.images?.length) {
        const { data: covers } = await supabase.from("flyers").select("cover_url").in("cover_url", product.images);
        fresh.image_urls = flyerSecond(product.images, new Set((covers ?? []).map((c) => c.cover_url as string)));
      }
      // Facebook cobra en soles; si en la tienda quedó en otra moneda se
      // respeta el precio en soles que ya estaba.
      if (product.currency === "PEN" && Number(product.price) > 0) fresh.price_pen = Number(product.price);

      const { error: saveError } = await supabase.from("publications").update(fresh).eq("item_id", itemId);
      if (saveError) throw new Error(saveError.message);

      return json({
        data: {
          title: fresh.title,
          description: fresh.description ?? null,
          imageUrls: fresh.image_urls ?? null,
          pricePen: fresh.price_pen ?? null,
        },
      });
    } catch (err) {
      console.error(err);
      return json({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
  }

  // Pasa a texto enriquecido la descripción de productos que ya están en la
  // tienda (solo la descripción; el resto se reenvía igual). dryRun devuelve
  // el antes/después sin guardar.
  if (body.action === "store-richify") {
    try {
      const store = new RevoltStorePublishTarget(storeBaseUrl, storeAdminPassword);
      const ids = Array.isArray(body.productIds) ? body.productIds.map(String).slice(0, 10) : [];
      const results = [];
      for (const id of ids) {
        const product = await store.fetchProduct(id);
        if (!product) {
          results.push({ id, status: "not-found" });
          continue;
        }
        if (isRichDescription(product.description)) {
          results.push({ id, slug: product.slug, status: "already-rich" });
          continue;
        }
        const plain = storeDescriptionToText(product.description);
        const html = marketingTextToHtml(plain);
        const after = storeDescriptionToText(html);
        if (body.dryRun) {
          results.push({ id, slug: product.slug, status: "dry-run", before: product.description, html, plain, after });
          continue;
        }
        const saved = await store.updateDescription(id, html);
        results.push({ id, slug: product.slug, status: "updated", saved: saved.description });
      }
      return json({ data: results });
    } catch (err) {
      console.error(err);
      return json({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
  }

  // Corrige "GeForce RTX 3000" → "Quadro RTX 3000" en laptops ya publicadas en
  // la tienda. dryRun devuelve lo que cambiaría sin guardar.
  if (body.action === "store-fix-gpu") {
    try {
      const store = new RevoltStorePublishTarget(storeBaseUrl, storeAdminPassword);
      const ids = Array.isArray(body.productIds) ? body.productIds.map(String).slice(0, 10) : [];
      const results = [];
      for (const id of ids) {
        const product = await store.fetchProduct(id);
        if (!product) {
          results.push({ id, status: "not-found" });
          continue;
        }
        const changed = await store.fixGpuName(product, Boolean(body.dryRun));
        const status = !Object.keys(changed).length ? "unchanged" : body.dryRun ? "dry-run" : "updated";
        results.push({ id, slug: product.slug, status, changed });
      }
      return json({ data: results });
    } catch (err) {
      console.error(err);
      return json({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
  }

  const service = new PublishService(
    new SupabaseConfigProvider(supabase),
    new EbayMarketplaceClient(new EbayTokenStore(supabase)),
    new RevoltStorePublishTarget(storeBaseUrl, storeAdminPassword),
    new SupabasePublicationRepository(supabase),
  );

  try {
    if (body.action === "publish") {
      const result = await service.publish({
        itemId: String(body.itemId ?? ""),
        title: String(body.title ?? ""),
        description: String(body.description ?? ""),
        priceUsd: Number(body.priceUsd),
        imageUrls: Array.isArray(body.imageUrls) ? body.imageUrls.map(String) : [],
        queueForFacebook: Boolean(body.queueForFacebook),
      });
      return json({ data: result });
    }

    return json({ error: "action inválida: usá 'resolve' o 'publish'." }, 400);
  } catch (err) {
    console.error(err);
    return json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

/** Para Facebook: una foto real de portada, el flyer segundo y el resto después. */
function flyerSecond(urls: string[], flyers: Set<string>): string[] {
  const real = urls.filter((u) => !flyers.has(u));
  if (!real.length || real.length === urls.length) return urls;
  return [real[0]!, ...urls.filter((u) => flyers.has(u)), ...real.slice(1)];
}
