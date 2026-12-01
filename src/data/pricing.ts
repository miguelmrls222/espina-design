import { CATALOGO, CROSS_SELL } from './catalog.generated'
import type { LineaPrecio, Producto, Totales } from './types'

export { CATALOGO, CROSS_SELL }
export type { LineaPrecio, Producto, Totales }

export const MONEDA = 'MXN'

// Promoción de diciembre 2026: 30% en toda la tienda. Una sola referencia horaria (Hermosillo, UTC-7,
// sin horario de verano) para el navegador y el servidor. El descuento es el mismo todo el mes; lo que
// se renueva cada 3 días es la cuenta regresiva.
export const PROMO = {
  porcentaje: 30,
  inicia: '2026-12-01T00:00:00-07:00',
  // Exclusivo: la promo dura hasta el 31 de diciembre de 2026 a las 23:59:59.
  termina: '2027-01-01T00:00:00-07:00',
  cicloDias: 3,
} as const

export const ENVIO_GRATIS_MINIMO = 1250
export const CANTIDAD_MAXIMA = 10
// Con 7 líneas el JSON de metadata.cart nunca pasa de 500 caracteres (ver tests/pricing.test.ts)
export const LINEAS_MAXIMAS = 7

const PROMO_INICIA_MS = Date.parse(PROMO.inicia)
const PROMO_TERMINA_MS = Date.parse(PROMO.termina)
const CICLO_MS = PROMO.cicloDias * 24 * 60 * 60 * 1000

export function isPromoActiva(ahora: number = Date.now()): boolean {
  return ahora >= PROMO_INICIA_MS && ahora < PROMO_TERMINA_MS
}

/**
 * Milisegundos hasta el cierre del ciclo de 3 días en curso (o del fin de la promo, lo que ocurra antes).
 * Al llegar a cero el ciclo se reinicia solo: nunca queda en 0 ni es negativo mientras la promo esté activa.
 * Con la promo inactiva devuelve 0.
 */
export function msRestantesPromo(ahora: number = Date.now()): number {
  if (!isPromoActiva(ahora)) return 0
  const ciclo = Math.floor((ahora - PROMO_INICIA_MS) / CICLO_MS)
  const finCiclo = PROMO_INICIA_MS + (ciclo + 1) * CICLO_MS
  return Math.min(finCiclo, PROMO_TERMINA_MS) - ahora
}

export function precioUnitario(precioBase: number, ahora: number = Date.now()): number {
  if (!isPromoActiva(ahora)) return Math.round(precioBase)
  return Math.round(precioBase * (100 - PROMO.porcentaje) / 100)
}

export function calcularTotales(lineas: readonly LineaPrecio[], ahora: number = Date.now()): Totales {
  const promoActiva = isPromoActiva(ahora)
  let subtotal = 0
  let total = 0
  for (const linea of lineas) {
    subtotal += Math.round(linea.precio) * linea.cantidad
    total += precioUnitario(linea.precio, ahora) * linea.cantidad
  }
  return {
    subtotal,
    descuento: subtotal - total,
    total,
    promoActiva,
    envioGratis: total >= ENVIO_GRATIS_MINIMO,
  }
}

export function productosActivos(): Producto[] {
  return CATALOGO.filter(p => p.activo !== false)
}

export function buscarProductoPorSlug(slug: string): Producto | undefined {
  return CATALOGO.find(p => p.slug === slug && p.activo !== false)
}

function normalizar(texto: string): string {
  return texto.normalize('NFC').toLowerCase().trim()
}

export function buscarProductoPorNombre(nombre: string): Producto | undefined {
  const objetivo = normalizar(nombre)
  return CATALOGO.find(p => p.activo !== false && normalizar(p.nombre) === objetivo)
}

/** Piezas disponibles, o null si el producto no tiene límite numérico. */
export function cantidadDisponible(producto: Producto): number | null {
  const valor = producto.cantidad_disponible ?? (typeof producto.stock === 'number' ? producto.stock : undefined)
  return typeof valor === 'number' && Number.isFinite(valor) && valor >= 0 ? Math.floor(valor) : null
}

export function estaDisponible(producto: Producto): boolean {
  return producto.stock !== 'agotado' && cantidadDisponible(producto) !== 0
}

/** Máximo de piezas que se pueden comprar de un producto (suma de todos sus colores). */
export function limiteCompra(producto: Producto): number {
  const disponibles = cantidadDisponible(producto)
  return disponibles === null ? CANTIDAD_MAXIMA : Math.min(CANTIDAD_MAXIMA, disponibles)
}

export function formatearMonto(valor: number): string {
  return valor.toLocaleString('es-MX')
}
