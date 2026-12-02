import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getInstallmentsInfo } from '../src/data/installments'
import { precioUnitario } from '../src/data/pricing'

test('MSI: menos de $300 no muestra nada', () => {
  assert.equal(getInstallmentsInfo(299), null)
  assert.equal(getInstallmentsInfo(0), null)
  assert.equal(getInstallmentsInfo(NaN), null)
})

test('MSI: umbrales 300/600/900 (máximo 9 meses)', () => {
  assert.equal(getInstallmentsInfo(300)?.meses, 3)
  assert.equal(getInstallmentsInfo(599)?.meses, 3)
  assert.equal(getInstallmentsInfo(600)?.meses, 6)
  assert.equal(getInstallmentsInfo(899)?.meses, 6)
  assert.equal(getInstallmentsInfo(900)?.meses, 9)
  assert.equal(getInstallmentsInfo(1200)?.meses, 9)
  assert.equal(getInstallmentsInfo(5000)?.meses, 9)
})

test('MSI: mensual redondeado hacia arriba y texto', () => {
  const i = getInstallmentsInfo(1000)!
  assert.equal(i.meses, 9)
  assert.equal(i.mensual, 112)
  assert.equal(i.texto, 'Hasta 9 meses sin intereses')
})

test('MSI: se calcula sobre el precio con descuento', () => {
  const promo = Date.parse('2026-12-10T12:00:00-07:00')
  const sinPromo = Date.parse('2027-02-01T12:00:00-07:00')
  assert.equal(precioUnitario(1000, promo), 700)
  assert.equal(getInstallmentsInfo(precioUnitario(1000, promo))?.meses, 6)
  assert.equal(getInstallmentsInfo(precioUnitario(1000, sinPromo))?.meses, 9)
})
