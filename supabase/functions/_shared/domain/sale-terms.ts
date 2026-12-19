/**
 * Condiciones de venta que salen en el texto de cada publicación (tienda y
 * Facebook). Se cambian acá, una sola vez, y no a mano en cada laptop.
 *
 * WARRANTY_MONTHS tiene que coincidir con el de REVOLT-LAP
 * (src/lib/config/site.ts), que es lo que dice el resto de la página.
 */
export const WARRANTY_MONTHS = 6;

/**
 * Primera línea, igual en la tienda y en Facebook. La garantía de 30 días
 * cuando se pide rebaja NO va en el texto: la tienda la muestra en un recuadro
 * aparte, bajo la descripción (REVOLT-LAP, siteConfig.product.discountNote).
 */
export const LEAD_LINE = `Incluye cargador · ${WARRANTY_MONTHS} meses de garantía · boleta`;

/** Control de calidad en una sola línea, solo en la ficha de la tienda. */
export const QUALITY_LINE = "Control de calidad REVOLT: cada equipo pasa diagnóstico y pruebas antes de publicarse.";

export const CONDITION_LINE = "Estado: usado, buen estado, todo funciona";

export const DELIVERY_LINE = "Entrega en Arequipa y envíos a todo el Perú.";
