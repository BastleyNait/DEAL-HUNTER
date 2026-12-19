/**
 * Condiciones de venta que salen en el texto de cada publicación (tienda y
 * Facebook). Se cambian acá, una sola vez, y no a mano en cada laptop.
 *
 * WARRANTY_MONTHS y DISCOUNT_WARRANTY_DAYS tienen que coincidir con los de
 * REVOLT-LAP (src/lib/config/site.ts), que es lo que dice el resto de la página.
 */
export const WARRANTY_MONTHS = 6;

/**
 * Garantía cuando por Facebook Marketplace se negocia una rebaja sobre el
 * precio publicado. NO va en el texto: se acuerda al negociar. Con el cupón
 * de la tienda la garantía sigue siendo de WARRANTY_MONTHS meses; la tienda lo
 * aclara en una nota chica bajo el precio.
 */
export const DISCOUNT_WARRANTY_DAYS = 30;

/** Primera línea, igual en la tienda y en Facebook. */
export const LEAD_LINE = `Incluye cargador · ${WARRANTY_MONTHS} meses de garantía · boleta`;

/** Línea de uso, solo si eBay dice que aplica. */
export const GPU_USE_LINE = "Con gráfica NVIDIA dedicada, para AutoCAD, Revit, SketchUp y programación.";
export const CONVERTIBLE_USE_LINE = "Laptop y tablet en uno: la pantalla táctil gira 360°.";

export const DELIVERY_LINE = "Envíos a todo el Perú y entrega en Arequipa.";

/** Cierre del texto de Facebook, con el link de la ficha de la tienda. */
export const MORE_PHOTOS_PREFIX = "Más fotos";
