import { AppError } from './http'

export const METADATA_MAX_CLAVES = 50
export const METADATA_MAX_CLAVE = 40
export const METADATA_MAX_VALOR = 500

export function validarMetadata(entradas: Record<string, string | undefined>): Record<string, string> {
  const resultado: Record<string, string> = {}
  for (const [clave, valor] of Object.entries(entradas)) {
    if (valor === undefined || valor === '') continue
    if (clave.length > METADATA_MAX_CLAVE || /[[\]]/.test(clave)) {
      throw new AppError(500, 'metadata_clave', `Clave de metadata inválida: ${clave}`)
    }
    if (valor.length > METADATA_MAX_VALOR) {
      throw new AppError(400, 'metadata_excedida', 'El pedido es demasiado grande. Divídelo en dos compras.')
    }
    resultado[clave] = valor
  }
  if (Object.keys(resultado).length > METADATA_MAX_CLAVES) {
    throw new AppError(400, 'metadata_excedida', 'El pedido es demasiado grande. Divídelo en dos compras.')
  }
  return resultado
}

// metadata.cart debe caber en METADATA_MAX_VALOR: si el JSON se pasa, se acortan los nombres (nunca precios ni cantidades)
// en vez de rechazar la compra.
export function compactarCarrito(
  lineas: Array<{ n: string; p: number; c: number; col: string }>,
  maximo: number = METADATA_MAX_VALOR,
): string {
  for (const largo of [Infinity, 30, 20, 12, 8]) {
    const texto = JSON.stringify(lineas.map(l => ({ ...l, n: l.n.length > largo ? `${l.n.slice(0, largo - 1)}…` : l.n })))
    if (texto.length <= maximo) return texto
  }
  return JSON.stringify(lineas.map(l => ({ ...l, n: l.n.slice(0, 7) })))
}
