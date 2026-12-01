import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  CATALOGO,
  CROSS_SELL,
  LINEAS_MAXIMAS,
  ENVIO_GRATIS_MINIMO,
  PROMO,
  buscarProductoPorNombre,
  buscarProductoPorSlug,
  calcularTotales,
  isPromoActiva,
  msRestantesPromo,
  precioUnitario,
} from '../src/data/pricing'
import { validarMetadata } from '../functions/_lib/metadata'
import { AppError } from '../functions/_lib/http'

const antes = Date.parse('2026-12-31T23:59:58-07:00') // último segundo de la promo
const despues = Date.parse('2027-01-01T00:00:00-07:00')
const previa = Date.parse('2026-11-30T23:59:59-07:00')
const inicio = Date.parse('2026-12-01T00:00:00-07:00')
const DIA = 24 * 60 * 60 * 1000

test('la promo de diciembre: 30%, del 1 al 31 de diciembre de 2026, en una sola referencia horaria', () => {
  assert.equal(PROMO.porcentaje, 30)
  assert.equal(PROMO.inicia, '2026-12-01T00:00:00-07:00')
  assert.equal(PROMO.termina, '2027-01-01T00:00:00-07:00')
  assert.equal(isPromoActiva(previa), false)
  assert.equal(isPromoActiva(inicio), true)
  assert.equal(isPromoActiva(antes), true)
  assert.equal(isPromoActiva(despues), false)
})

test('cuenta regresiva: ciclos de 3 días que se reinician sin llegar a 0 ni ser negativos', () => {
  assert.equal(msRestantesPromo(inicio), 3 * DIA)
  assert.equal(msRestantesPromo(inicio + DIA), 2 * DIA)
  assert.equal(msRestantesPromo(inicio + 3 * DIA - 1000), 1000)
  // justo al terminar el ciclo vuelve a 3 días
  assert.equal(msRestantesPromo(inicio + 3 * DIA), 3 * DIA)
  assert.equal(msRestantesPromo(inicio + 6 * DIA), 3 * DIA)
  // Barrido de todo diciembre cada 7 minutos: siempre entre 1 ms y 3 días
  for (let t = inicio; t < Date.parse('2027-01-01T00:00:00-07:00'); t += 7 * 60 * 1000) {
    const r = msRestantesPromo(t)
    assert.ok(r > 0 && r <= 3 * DIA, `fuera de rango en ${new Date(t).toISOString()}: ${r}`)
  }
})

test('el último ciclo se acorta para terminar el 31 de diciembre a las 23:59:59', () => {
  // 31 días = 10 ciclos de 3 días + 1 día: el ciclo 11 empieza el 31 de dic a las 00:00 y dura 1 día
  assert.equal(msRestantesPromo(Date.parse('2026-12-31T00:00:00-07:00')), DIA)
  assert.equal(msRestantesPromo(antes), 2000)
  assert.equal(msRestantesPromo(despues), 0)
  assert.equal(msRestantesPromo(previa), 0)
})

test('precios con y sin promo (30%)', () => {
  assert.equal(precioUnitario(489, antes), 342)
  assert.equal(precioUnitario(489, despues), 489)
  assert.equal(precioUnitario(489, previa), 489)
  assert.equal(precioUnitario(789, antes), 552)
  assert.equal(precioUnitario(1000, inicio), 700)
})

test('totales: descuento por unidad redondeada y envío gratis sobre el total', () => {
  const lineas = [{ precio: 489, cantidad: 2 }, { precio: 589, cantidad: 1 }]
  const conPromo = calcularTotales(lineas, antes)
  assert.equal(conPromo.subtotal, 1567)
  assert.equal(conPromo.total, 342 * 2 + 412)
  assert.equal(conPromo.descuento, conPromo.subtotal - conPromo.total)
  assert.equal(conPromo.envioGratis, false) // 1096 < 1250: el envío gratis se mide sobre el total con descuento
  const sinPromo = calcularTotales(lineas, despues)
  assert.equal(sinPromo.descuento, 0)
  assert.equal(sinPromo.total, 1567)
  assert.equal(sinPromo.envioGratis, true)
  assert.equal(calcularTotales([{ precio: 489, cantidad: 1 }], despues).envioGratis, false)
})

test('catálogo: slugs únicos, búsqueda por nombre y cross-sell válido', () => {
  const slugs = CATALOGO.map(p => p.slug)
  assert.equal(new Set(slugs).size, slugs.length)
  assert.equal(buscarProductoPorNombre('  TARJETERO CARDÓN ')?.slug, 'tarjetero-cardon')
  assert.equal(buscarProductoPorSlug('no-existe'), undefined)
  for (const slug of CROSS_SELL) assert.ok(buscarProductoPorSlug(slug), `cross-sell desconocido: ${slug}`)
})

test('metadata.cart (formato del Worker de abandonados) cabe en 500 caracteres con el máximo de líneas', () => {
  const mayor = [...CATALOGO].sort((x, y) => y.nombre.length - x.nombre.length)[0]
  const colorLargo = (mayor.colores ?? []).reduce((m, c) => (c.length > m.length ? c : m), '')
  const lineas = Array.from({ length: LINEAS_MAXIMAS }, () => ({ n: mayor.nombre, p: 99999, c: 10, col: colorLargo }))
  const json = JSON.stringify(lineas)
  assert.ok(json.length <= 500, `mide ${json.length}`)
  assert.deepEqual(Object.keys(JSON.parse(json)[0]), ['n', 'p', 'c', 'col'])
})

test('metadata: rechaza valores o claves fuera de límite y omite vacíos', () => {
  assert.throws(() => validarMetadata({ x: 'a'.repeat(501) }), (e: unknown) => e instanceof AppError && e.code === 'metadata_excedida')
  assert.throws(() => validarMetadata({ 'a[b]': '1' }), AppError)
  assert.deepEqual(validarMetadata({ a: '1', b: '', c: undefined }), { a: '1' })
  const demasiadas: Record<string, string> = {}
  for (let i = 0; i < 51; i++) demasiadas[`k${i}`] = '1'
  assert.throws(() => validarMetadata(demasiadas), AppError)
})
