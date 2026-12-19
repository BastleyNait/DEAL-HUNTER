/**
 * Condiciones de venta que salen en el texto de cada publicación (tienda y
 * Facebook). Se cambian acá, una sola vez, y no a mano en cada laptop.
 *
 * WARRANTY_MONTHS tiene que coincidir con el de REVOLT-LAP
 * (src/lib/config/site.ts), que es lo que dice el resto de la página.
 */
export const WARRANTY_MONTHS = 6;

/** Garantía cuando se compra con descuento o cupón. */
export const DISCOUNT_WARRANTY_DAYS = 30;

/** Primera línea, igual en la tienda y en Facebook. */
export const LEAD_LINE = `Incluye cargador · ${WARRANTY_MONTHS} meses de garantía · boleta`;

/** Segunda línea, solo en la ficha de la tienda (en Facebook no se habla de descuentos). */
export const DISCOUNT_NOTE = `Si compras con descuento o cupón, la garantía es de ${DISCOUNT_WARRANTY_DAYS} días.`;

/** Control de calidad en una sola línea, solo en la ficha de la tienda. */
export const QUALITY_LINE = "Control de calidad REVOLT: cada equipo pasa diagnóstico y pruebas antes de publicarse.";

export const CONDITION_LINE = "Estado: usado, buen estado, todo funciona";

export const DELIVERY_LINE = "Entrega en Arequipa y envíos a todo el Perú.";
