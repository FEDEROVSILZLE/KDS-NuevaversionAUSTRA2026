// lib/confirmarItems.js
// Confirmar / marcar ítems de pedidos de sucursal SIN pisar estados (pendientes A4).
//
// Solo se toca un ítem si:
//   1. es del sector que confirma (assigned_sector_id), y
//   2. todavía está pendiente (PENDING_CONFIRMATION o IN_PRODUCTION).
// Un ítem que ya salió en un remito, o que confirmó otra pantalla, queda afuera
// y se informa como "rechazado" para que el front avise y recargue.
//
// La cantidad confirmada puede ser mayor a la pedida (se manda más), pero tiene que
// ser un número >= 0.
import { prisma } from '@/lib/prisma'

const PENDIENTES = ['PENDING_CONFIRMATION', 'IN_PRODUCTION']

// Armado y Depósito cargan lo suyo directo al camión: al confirmar ya queda el OK de carga
// y pasa a Remitos. Lo de Fábrica y Fraccionado necesita el OK de Depósito ("Para cargar").
const CARGA_DIRECTA = ['ARMADO', 'DEPOSITO']

export function cantidadValida(v) {
  if (v === null || v === undefined || v === '') return null
  if (typeof v === 'number' && Number.isNaN(v)) return null   // sin cantidad en pantalla → se mantiene la guardada
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 && n < 9999999 ? n : undefined
}

async function sectorId(code) {
  const s = await prisma.sectors.findUnique({ where: { code }, select: { id: true } })
  if (!s) throw new Error(`Sector ${code} no configurado`)
  return s.id
}

// confirmaciones: [{ item_id, confirmed_quantity, listo }]
export async function confirmarItemsDeSector({ sectorCode, confirmaciones, usuario, soloEnProceso = false }) {
  const sid = await sectorId(sectorCode)
  const listos = (confirmaciones || []).filter(c => c?.listo && c.item_id)

  let confirmados = 0
  const rechazados = []

  await prisma.$transaction(async (tx) => {
    for (const c of listos) {
      const cantidad = cantidadValida(c.confirmed_quantity)
      if (cantidad === undefined) { rechazados.push({ item_id: c.item_id, motivo: 'cantidad inválida' }); continue }

      const r = await tx.branch_order_items.updateMany({
        where: {
          id:                 c.item_id,
          assigned_sector_id: sid,
          item_status:        { in: soloEnProceso ? ['IN_PRODUCTION'] : PENDIENTES },
        },
        data: {
          ...(cantidad !== null && { confirmed_quantity: cantidad }),
          item_status:  'READY_FOR_PICKUP',
          confirmed_by: usuario,
          confirmed_at: new Date(),
          ...(CARGA_DIRECTA.includes(sectorCode) && {
            load_checked_at: new Date(),
            load_checked_by: usuario,
            ...(cantidad !== null && { load_quantity: cantidad }),
          }),
        },
      })
      if (r.count === 1) confirmados++
      else rechazados.push({ item_id: c.item_id, motivo: 'ya no estaba pendiente' })
    }
  })

  return { listos: listos.length, confirmados, rechazados }
}

// Marcar / desmarcar "en proceso" (Fábrica, Fraccionado). Solo sobre ítems pendientes del sector.
export async function marcarItemDeSector({ sectorCode, item_id, marcado, cantidad }) {
  const sid = await sectorId(sectorCode)
  const item = await prisma.branch_order_items.findFirst({
    where: { id: item_id, assigned_sector_id: sid },
    select: { item_status: true, requested_quantity: true },
  })
  if (!item) return { status: 404, body: { error: 'Item no encontrado para este sector' } }
  if (!PENDIENTES.includes(item.item_status)) {
    // Ya confirmado o despachado: no se toca
    return { status: 200, body: { ok: true, skipped: true, item_status: item.item_status } }
  }

  let cant = null
  if (marcado) {
    cant = cantidadValida(cantidad)
    if (cant === undefined) return { status: 400, body: { error: 'Cantidad inválida' } }
    if (cant === null) cant = item.requested_quantity
  }

  const r = await prisma.branch_order_items.updateMany({
    where: { id: item_id, assigned_sector_id: sid, item_status: { in: PENDIENTES } },
    data: {
      item_status:        marcado ? 'IN_PRODUCTION' : 'PENDING_CONFIRMATION',
      confirmed_quantity: marcado ? cant : null,
    },
  })
  return { status: 200, body: r.count ? { ok: true } : { ok: true, skipped: true } }
}
