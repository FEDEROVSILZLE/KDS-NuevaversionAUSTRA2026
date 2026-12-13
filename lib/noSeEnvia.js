// lib/noSeEnvia.js
// "No se envía" (paso 22): el ítem no sale para la sucursal.
// Queda CANCELLED con cantidad 0 y la nota "No se envía"; el trigger de la base
// lo saca de la cuenta del pedido, así el pedido igual se cierra.
//
// Quién puede:
//   ARMADO   → sus propios ítems (empanadas)
//   DEPOSITO → los suyos y los de Fábrica / Fraccionado (los controla al cargar)
// Nunca sobre un ítem que ya salió en un remito.
import { prisma } from '@/lib/prisma'

export const NOTA_NO_SE_ENVIA = 'No se envía'

export const SECTORES_QUE_PUEDE = {
  ARMADO:   ['ARMADO'],
  DEPOSITO: ['DEPOSITO', 'FABRICA', 'FRACCIONADO'],
}

const MARCABLES = ['PENDING_CONFIRMATION', 'IN_PRODUCTION', 'READY_FOR_PICKUP']

export async function marcarNoSeEnvia({ como, item_ids, usuario, nota = NOTA_NO_SE_ENVIA }) {
  const sectores = SECTORES_QUE_PUEDE[como]
  if (!sectores) throw new Error(`Sector ${como} no puede marcar "No se envía"`)
  const ids = [...new Set((item_ids || []).filter(Boolean))]
  if (!ids.length) return { marcados: 0, rechazados: [] }

  const r = await prisma.branch_order_items.updateMany({
    where: {
      id:             { in: ids },
      item_status:    { in: MARCABLES },
      sectors:        { is: { code: { in: sectores } } },
      shipment_items: { none: {} },
    },
    data: {
      item_status:        'CANCELLED',
      confirmed_quantity: 0,
      load_quantity:      0,
      item_notes:         nota,
      confirmed_by:       usuario,
      confirmed_at:       new Date(),
    },
  })

  let rechazados = []
  if (r.count < ids.length) {
    const marcados = await prisma.branch_order_items.findMany({
      where: { id: { in: ids }, item_status: 'CANCELLED', item_notes: nota },
      select: { id: true },
    })
    const ok = new Set(marcados.map(m => m.id))
    rechazados = ids.filter(id => !ok.has(id))
  }
  return { marcados: r.count, rechazados }
}
