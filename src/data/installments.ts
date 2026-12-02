// Meses sin intereses (MSI): aviso informativo en la tienda.
// Los mínimos coinciden con los predeterminados de Stripe México
// (https://docs.stripe.com/payments/mx-installments). Si en el Dashboard de Stripe
// activas otros planes o montos mínimos, ajusta SOLO esta tabla.
// Stripe decide al final qué planes ve cada cliente (emisor, tarjeta, cuenta),
// por eso el texto siempre habla de "hasta" y el aviso es solo informativo.

export interface PlanMsi {
  meses: number
  minimo: number // MXN
}

// Solo los plazos activos en la tienda: 3, 6 y 9 meses. De mayor a menor: se elige el primero cuyo mínimo se alcance.
export const PLANES_MSI: readonly PlanMsi[] = [
  { meses: 9, minimo: 900 },
  { meses: 6, minimo: 600 },
  { meses: 3, minimo: 300 },
]

export interface InstallmentsInfo {
  meses: number
  mensual: number // pago aproximado por mes, redondeado hacia arriba (MXN)
  texto: string // "Hasta 6 meses sin intereses"
}

export function getInstallmentsInfo(amountMxn: number): InstallmentsInfo | null {
  if (!Number.isFinite(amountMxn) || amountMxn <= 0) return null
  const plan = PLANES_MSI.find(p => amountMxn >= p.minimo)
  if (!plan) return null
  return {
    meses: plan.meses,
    mensual: Math.ceil(amountMxn / plan.meses),
    texto: `Hasta ${plan.meses} meses sin intereses`,
  }
}
