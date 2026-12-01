import { revisarImagen } from './tipo-imagen.mjs'
import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')
const carpeta = join(raiz, 'src', 'data', 'productos')
const salida = join(raiz, 'src', 'data', 'catalog.generated.ts')

function leerCabecera(ruta) {
  const fd = openSync(ruta, 'r')
  try {
    const buf = Buffer.alloc(262144)
    return buf.subarray(0, readSync(fd, buf, 0, buf.length, 0))
  } finally {
    closeSync(fd)
  }
}

const archivos = readdirSync(carpeta)
  .filter(nombre => nombre.endsWith('.json'))
  .sort()

const SLUG_VALIDO = /^[a-z0-9]+(-[a-z0-9]+)*$/
const LIMITE_AVISO_BYTES = 1.5 * 1048576
const errores = []

function normalizarFotos(valor) {
  const lista = Array.isArray(valor) ? valor : typeof valor === 'string' ? [valor] : []
  return lista.map(foto => (typeof foto === 'string' ? foto.trim() : '')).filter(Boolean)
}

function leerProducto(nombreArchivo) {
  const producto = JSON.parse(readFileSync(join(carpeta, nombreArchivo), 'utf8'))
  const fotos = normalizarFotos(producto.fotos)
  if (typeof producto.slug !== 'string' || !SLUG_VALIDO.test(producto.slug)) {
    errores.push(`${nombreArchivo}: el slug "${producto.slug}" no es válido (solo minúsculas, números y guiones, ej. tarjetero-dmc)`)
  }
  if (typeof producto.nombre !== 'string' || !producto.nombre.trim()) errores.push(`${nombreArchivo}: falta el nombre`)
  if (typeof producto.precio !== 'number' || !(producto.precio > 0)) errores.push(`${nombreArchivo}: el precio debe ser un número mayor que 0`)
  if (typeof producto.dimensiones === 'string') {
    producto.dimensiones = producto.dimensiones.trim()
    if (!producto.dimensiones) delete producto.dimensiones
  } else {
    delete producto.dimensiones
  }
  if (producto.cantidad_disponible !== undefined && producto.cantidad_disponible !== null && producto.cantidad_disponible !== '') {
    const n = Number(producto.cantidad_disponible)
    if (!Number.isInteger(n) || n < 0) errores.push(`${nombreArchivo}: las piezas disponibles deben ser un número entero de 0 en adelante`)
    else producto.cantidad_disponible = n
  } else {
    delete producto.cantidad_disponible
  }
  for (const foto of fotos) {
    if (!foto.startsWith('/')) continue
    const ruta = join(raiz, 'public', decodeURIComponent(foto))
    if (!existsSync(ruta)) {
      errores.push(`${nombreArchivo}: la imagen ${foto} no existe en public/ (revisa mayúsculas, espacios y extensión)`)
    } else if (revisarImagen(foto, leerCabecera(ruta))) {
      errores.push(`${nombreArchivo}: ${revisarImagen(foto, leerCabecera(ruta))}`)
    } else if (statSync(ruta).size > LIMITE_AVISO_BYTES) {
      console.warn(`Aviso: ${foto} pesa ${(statSync(ruta).size / 1048576).toFixed(1)} MB; conviene reducirla a menos de 0.5 MB (ver docs/GUIA-IMAGENES.md)`)
    }
  }
  return { ...producto, fotos }
}

const productos = archivos.map(leerProducto)
const repetidos = productos.map(p => p.slug).filter((slug, i, todos) => todos.indexOf(slug) !== i)
if (repetidos.length) errores.push(`slugs repetidos: ${[...new Set(repetidos)].join(', ')}`)
if (errores.length) throw new Error(`Catálogo inválido:\n - ${errores.join('\n - ')}`)

const crudo = JSON.parse(readFileSync(join(raiz, 'src', 'data', 'cross-sell.json'), 'utf8'))
const slugsCrossSell = Array.isArray(crudo) ? crudo : crudo.items
if (!Array.isArray(slugsCrossSell) || slugsCrossSell.some(slug => typeof slug !== 'string')) {
  throw new Error('cross-sell.json debe ser un arreglo de slugs o { "items": [...] }')
}

// Un producto borrado desde el CMS no debe romper el sitio por seguir en la lista de recomendados.
const slugsExistentes = new Set(productos.map(p => p.slug))
const desconocidos = slugsCrossSell.filter(slug => !slugsExistentes.has(slug))
if (desconocidos.length) console.warn(`Aviso: cross-sell.json menciona productos que ya no existen y se omiten: ${desconocidos.join(', ')}`)
const crossSellValidos = slugsCrossSell.filter(slug => slugsExistentes.has(slug))

const contenido = `import type { Producto } from './types'

export const CATALOGO: readonly Producto[] = ${JSON.stringify(productos, null, 2)}

export const CROSS_SELL: readonly string[] = ${JSON.stringify(crossSellValidos, null, 2)}
`

writeFileSync(salida, contenido)
console.log(`catalog.generated.ts: ${archivos.length} productos`)

// ─── Datos estructurados (Google): la lista de productos del index.html se regenera con el catálogo ───
const rutaIndex = join(raiz, 'index.html')
const html = readFileSync(rutaIndex, 'utf8')
const patron = /(<script type="application\/ld\+json">\s*)(\{[^<]*?"@type":\s*"ItemList"[^<]*?\})(\s*<\/script>)/
const coincidencia = html.match(patron)
if (!coincidencia) {
  console.warn('Aviso: no encontré el bloque JSON-LD ItemList en index.html; no se actualizó')
} else {
  const lista = JSON.parse(coincidencia[2])
  const activos = productos.filter(p => p.activo !== false)
  lista.itemListElement = activos.map((p, i) => {
    const agotado = p.stock === 'agotado' || p.cantidad_disponible === 0
    return {
      '@type': 'ListItem',
      position: i + 1,
      item: {
        '@type': 'Product',
        name: p.nombre,
        image: `https://espinadesign.com${p.fotos[0]}`,
        description: p.descripcion,
        sku: p.slug,
        brand: { '@type': 'Brand', name: 'Espina Design' },
        offers: {
          '@type': 'Offer',
          price: String(p.precio),
          priceCurrency: 'MXN',
          availability: agotado ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock',
        },
      },
    }
  })
  const bloque = JSON.stringify(lista, null, 2).split('\n').map((l, i) => (i === 0 ? l : '    ' + l)).join('\n')
  const nuevo = html.replace(patron, (_, a, __, c) => a + bloque + c)
  if (nuevo !== html) writeFileSync(rutaIndex, nuevo)
  console.log(`index.html: JSON-LD con ${activos.length} productos`)
}
