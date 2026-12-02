import { folioDesdeSesion } from '../../src/data/folio'
import { BREVO_BASE, destinoResenas, remitenteCorreo } from './config'
import { fetchConTiempo } from './http'
import type { SesionStripe } from './stripe'
import type { Env } from './types'
import { escaparHtml } from './validate'

export interface LineaCarrito {
  nombre: string
  precio: number
  cantidad: number
  color: string
}

// metadata.cart: JSON [{ n, p, c, col }] escrito por create-checkout. Se lee de forma defensiva:
// un valor ausente, truncado o manipulado nunca debe romper el webhook.
export function parsearCarrito(crudo: string | undefined | null): LineaCarrito[] {
  if (!crudo) return []
  let datos: unknown
  try {
    datos = JSON.parse(crudo)
  } catch {
    return []
  }
  if (!Array.isArray(datos)) return []
  const lineas: LineaCarrito[] = []
  for (const item of datos.slice(0, 20)) {
    if (typeof item !== 'object' || item === null) continue
    const { n, p, c, col } = item as Record<string, unknown>
    const precio = Number(p)
    const cantidad = Number(c)
    if (typeof n !== 'string' || !n.trim() || !Number.isFinite(precio) || precio < 0) continue
    lineas.push({
      nombre: n.trim().slice(0, 80),
      precio: Math.round(precio),
      cantidad: Number.isInteger(cantidad) && cantidad >= 1 && cantidad <= 99 ? cantidad : 1,
      color: typeof col === 'string' ? col.trim().slice(0, 30) : '',
    })
  }
  return lineas
}

export interface ResumenPedido {
  folio: string
  fecha: string
  email: string
  telefono: string
  nombre: string
  direccion: string
  lineas: LineaCarrito[]
  subtotal: number
  envio: number
  total: number
  guia: string
}

const pesos = (n: number): string => `$${n.toLocaleString('es-MX')} MXN`

export function resumirPedido(sesion: SesionStripe, guia = ''): ResumenPedido {
  const meta = sesion.metadata ?? {}
  const total = Math.round((sesion.amount_total ?? 0) / 100)
  const envio = Math.max(0, Math.round(Number(meta.envio_monto ?? 0)) || 0)
  const detalle = sesion.shipping_details ?? sesion.collected_information?.shipping_details ?? null
  const d = detalle?.address
  const direccion = d ? [d.line1, d.line2, d.city, d.state, d.postal_code].filter(Boolean).join(', ') : ''
  return {
    folio: folioDesdeSesion(sesion.id),
    fecha: sesion.created ? new Date(sesion.created * 1000).toISOString() : '',
    email: sesion.customer_details?.email || meta.email || '',
    telefono: meta.telefono || '',
    nombre: detalle?.name || '',
    direccion,
    lineas: parsearCarrito(meta.cart),
    subtotal: Math.max(0, total - envio),
    envio,
    total,
    guia: guia || meta.envio_guia || '',
  }
}

function filasProductos(lineas: LineaCarrito[]): string {
  if (lineas.length === 0) {
    return '<tr><td colspan="2" style="padding:6px 0;color:#666">Consulta el detalle de los productos en Stripe.</td></tr>'
  }
  return lineas
    .map(l => {
      const color = l.color ? ` — ${escaparHtml(l.color)}` : ''
      return `<tr><td style="padding:6px 0">${l.cantidad} × ${escaparHtml(l.nombre)}${color}</td><td style="padding:6px 0;text-align:right;white-space:nowrap">${pesos(l.precio * l.cantidad)}</td></tr>`
    })
    .join('')
}

function marco(titulo: string, intro: string, cuerpo: string): string {
  return `<!doctype html>
<html><body style="font-family:Helvetica,Arial,sans-serif;background:#f5f5f5;padding:20px;margin:0">
<table style="max-width:520px;margin:0 auto;background:#fff;padding:32px;width:100%">
<tr><td style="padding-bottom:8px"><h1 style="font-size:13px;text-transform:uppercase;letter-spacing:.12em;color:#000;margin:0">${escaparHtml(titulo)}</h1></td></tr>
<tr><td style="font-size:13px;color:#333;line-height:1.6;padding-bottom:16px">${intro}</td></tr>
<tr><td>${cuerpo}</td></tr>
</table></body></html>`
}

function tablaPedido(r: ResumenPedido): string {
  return `<table style="width:100%;font-size:13px;color:#333;line-height:1.5;border-collapse:collapse">
${filasProductos(r.lineas)}
<tr><td style="padding:10px 0 2px;border-top:1px solid #eee">Subtotal</td><td style="padding:10px 0 2px;border-top:1px solid #eee;text-align:right">${pesos(r.subtotal)}</td></tr>
<tr><td style="padding:2px 0">Envío</td><td style="padding:2px 0;text-align:right">${r.envio === 0 ? 'Gratis' : pesos(r.envio)}</td></tr>
<tr><td style="padding:6px 0;font-weight:bold;color:#000">Total</td><td style="padding:6px 0;text-align:right;font-weight:bold;color:#000">${pesos(r.total)}</td></tr>
</table>`
}

export function correoParaDuena(r: ResumenPedido): { subject: string; html: string } {
  const filas: Array<[string, string]> = [
    ['Folio', r.folio],
    ['Cliente', r.nombre],
    ['Correo', r.email],
    ['Teléfono', r.telefono],
    ['Envío a', r.direccion],
    ['Guía', r.guia || 'Pendiente'],
  ]
  const datos = filas
    .filter(([, v]) => v)
    .map(([k, v]) => `<tr><td style="padding:3px 0;font-weight:bold;color:#000;width:80px;vertical-align:top">${k}</td><td>${escaparHtml(v)}</td></tr>`)
    .join('')
  const cuerpo = `<table style="width:100%;font-size:13px;color:#333;line-height:1.5;margin-bottom:16px">${datos}</table>${tablaPedido(r)}`
  return {
    subject: `Nuevo pedido ${r.folio} — ${pesos(r.total)}`,
    html: marco('Nuevo pedido pagado', 'Entró una compra en espinadesign.com.', cuerpo),
  }
}

export function correoParaCliente(r: ResumenPedido): { subject: string; html: string } {
  const guia = r.guia ? `<p style="font-size:13px;color:#333;margin:16px 0 0">Número de guía: <strong>${escaparHtml(r.guia)}</strong></p>` : ''
  const intro = `${r.nombre ? `Hola ${escaparHtml(r.nombre.split(' ')[0])}, ` : ''}recibimos tu pago. Folio <strong>${escaparHtml(r.folio)}</strong>. Preparamos tu pedido y te avisaremos con el seguimiento del envío.`
  return {
    subject: `Tu pedido ${r.folio} — Espina Design`,
    html: marco('¡Gracias por tu compra!', intro, `${tablaPedido(r)}${guia}`),
  }
}

async function enviarCorreo(env: Env, para: string, contenido: { subject: string; html: string }, responderA?: string): Promise<void> {
  const respuesta = await fetchConTiempo(`${BREVO_BASE}/smtp/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'api-key': env.BREVO_API_KEY ?? '' },
    body: JSON.stringify({
      sender: remitenteCorreo(env),
      to: [{ email: para }],
      ...(responderA ? { replyTo: { email: responderA } } : {}),
      subject: contenido.subject,
      htmlContent: contenido.html,
    }),
  })
  if (!respuesta.ok) {
    const detalle = await respuesta.text().catch(() => '')
    throw new Error(`Brevo ${respuesta.status} ${detalle.slice(0, 200)}`)
  }
}

// Avisa de un pedido pagado: a la tienda y al cliente. Nunca lanza: un fallo de correo no debe afectar
// la guía de envío ni la respuesta a Stripe. Devuelve true si el aviso a la tienda salió.
export async function avisarPedido(env: Env, sesion: SesionStripe, guia = ''): Promise<boolean> {
  if (!env.BREVO_API_KEY) {
    console.warn('[pedido] BREVO_API_KEY sin configurar; no se envían avisos de pedido')
    return false
  }
  const resumen = resumirPedido(sesion, guia)
  const destino = destinoResenas(env)
  let tienda = false
  try {
    await enviarCorreo(env, destino, correoParaDuena(resumen))
    tienda = true
  } catch (error) {
    console.error(`[pedido] no se pudo avisar a la tienda (${sesion.id}): ${error instanceof Error ? error.message : error}`)
  }
  if (resumen.email) {
    try {
      await enviarCorreo(env, resumen.email, correoParaCliente(resumen), destino)
    } catch (error) {
      console.error(`[pedido] no se pudo confirmar al cliente (${sesion.id}): ${error instanceof Error ? error.message : error}`)
    }
  }
  return tienda
}
