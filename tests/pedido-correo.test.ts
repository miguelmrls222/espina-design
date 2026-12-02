import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { onRequest } from '../functions/api/stripe-webhook'
import { compactarCarrito } from '../functions/_lib/metadata'
import { correoParaCliente, correoParaDuena, parsearCarrito, resumirPedido } from '../functions/_lib/pedido-correo'
import { contexto, firmarStripe, instalarFetch, type Llamada } from './helpers'

test('parsearCarrito: lee líneas válidas y descarta basura sin lanzar', () => {
  assert.deepEqual(parsearCarrito(undefined), [])
  assert.deepEqual(parsearCarrito('no es json'), [])
  assert.deepEqual(parsearCarrito('{"a":1}'), [])
  const l = parsearCarrito('[{"n":"Billetera","p":664,"c":2,"col":"Negro"},{"x":1},null,{"n":"Llavero","p":"x","c":1}]')
  assert.deepEqual(l, [{ nombre: 'Billetera', precio: 664, cantidad: 2, color: 'Negro' }])
  assert.equal(parsearCarrito('[{"n":"A","p":10,"c":-3}]')[0].cantidad, 1)
})

test('compactarCarrito: cabe en 500 caracteres sin tocar precios ni cantidades', () => {
  const lineas = Array.from({ length: 7 }, (_, i) => ({ n: `Billetera bifold sahuaro edición especial ${i}`, p: 1234, c: 3, col: 'Negro mate' }))
  assert.ok(JSON.stringify(lineas).length > 500)
  const texto = compactarCarrito(lineas)
  assert.ok(texto.length <= 500)
  const parsed = JSON.parse(texto)
  assert.equal(parsed.length, 7)
  assert.ok(parsed.every((x: { p: number; c: number }) => x.p === 1234 && x.c === 3))
  assert.equal(compactarCarrito(lineas.slice(0, 1)), JSON.stringify(lineas.slice(0, 1)))
})

const sesion = {
  id: 'cs_test_abcdefghij123',
  payment_status: 'paid',
  created: 1764700000,
  amount_total: 81400,
  metadata: { email: 'ana@correo.com', telefono: '6624142998', envio_monto: '150', cart: JSON.stringify([{ n: '<b>Billetera</b>', p: 664, c: 1, col: 'Negro' }]) },
  customer_details: { email: 'ana@correo.com' },
  shipping_details: { name: 'Ana Pérez', address: { line1: 'Calle Sol #123', city: 'Hermosillo', state: 'Sonora', postal_code: '83170', country: 'MX' } },
}

test('correos: resumen con productos, subtotal/envío/total y HTML escapado', () => {
  const r = resumirPedido(sesion, 'TRK1')
  assert.equal(r.total, 814)
  assert.equal(r.envio, 150)
  assert.equal(r.subtotal, 664)
  const dueña = correoParaDuena(r)
  assert.match(dueña.subject, /Nuevo pedido .* \$814/)
  assert.ok(!dueña.html.includes('<b>Billetera'))
  assert.match(dueña.html, /&lt;b&gt;Billetera/)
  assert.match(dueña.html, /Calle Sol #123/)
  const cliente = correoParaCliente(r)
  assert.match(cliente.html, /TRK1/)
  assert.match(cliente.html, /Hola Ana/)
  assert.ok(!cliente.html.includes('6624142998'))
  assert.ok(!cliente.html.includes('Calle Sol'))
})

const SECRETO = 'whsec_prueba'
const ENV = { STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: SECRETO, SKYDROP_CLIENT_ID: 'id', SKYDROP_CLIENT_SECRET: 's', BREVO_API_KEY: 'brevo' }
const evento = JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed', data: { object: { id: sesion.id } } })
let restaurar = () => {}
afterEach(() => restaurar())

function rutas(meta: Record<string, string>, brevo: (l: Llamada) => unknown) {
  const estado = { ...sesion, metadata: { ...sesion.metadata, ...meta } }
  return [
    (l: Llamada) => (l.url.endsWith(`/checkout/sessions/${sesion.id}`) && l.method === 'GET' ? { body: estado } : undefined),
    (l: Llamada) => (l.url.endsWith(`/checkout/sessions/${sesion.id}`) && l.method === 'POST' ? { body: { id: sesion.id } } : undefined),
    (l: Llamada) => (l.url.includes('/smtp/email') ? (brevo(l) as never) : undefined),
  ]
}

async function enviar(): Promise<Response> {
  const firma = await firmarStripe(evento, SECRETO)
  return onRequest(contexto(new Request('https://espinadesign.com/api/stripe-webhook', { method: 'POST', headers: { 'stripe-signature': firma }, body: evento }), ENV))
}

test('webhook: pedido ya con guía manda dos correos una vez y marca aviso_enviado', async () => {
  const mock = instalarFetch(rutas({ envio_estado: 'creado', envio_guia: 'TRK9' }, () => ({ body: { messageId: 'm' } })))
  restaurar = mock.restaurar
  assert.equal((await enviar()).status, 200)
  const correos = mock.llamadas.filter(l => l.url.includes('/smtp/email'))
  assert.equal(correos.length, 2)
  assert.ok(correos.some(c => c.body.includes('ana@correo.com')))
  assert.ok(mock.llamadas.some(l => l.method === 'POST' && l.url.endsWith(`/checkout/sessions/${sesion.id}`) && l.body.includes('aviso_enviado')))
})

test('webhook: no reenvía si aviso_enviado ya está marcado, y un fallo de Brevo no rompe la respuesta', async () => {
  const uno = instalarFetch(rutas({ envio_estado: 'creado', aviso_enviado: '1' }, () => ({ body: {} })))
  restaurar = uno.restaurar
  assert.equal((await enviar()).status, 200)
  assert.equal(uno.llamadas.filter(l => l.url.includes('/smtp/email')).length, 0)
  uno.restaurar()
  const dos = instalarFetch(rutas({ envio_estado: 'creado' }, () => ({ status: 500, body: { message: 'x' } })))
  restaurar = dos.restaurar
  assert.equal((await enviar()).status, 200)
  assert.ok(!dos.llamadas.some(l => l.body.includes('aviso_enviado')))
})
