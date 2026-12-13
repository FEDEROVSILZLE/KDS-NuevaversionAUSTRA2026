// app/api/remitos/pedidos/route.js
// Remitos por ítem (paso 22).
//
// A Remitos llega solo lo que tiene OK de carga y todavía no salió:
//   - empanadas confirmadas por Armado y lo pickeado por Depósito (OK automático al confirmar)
//   - lo de Fábrica / Fraccionado que Depósito controló en "Para cargar"
// Se agrupa por sucursal, aunque venga de varios pedidos. Un remito por sucursal.
// El número (REM-AAAA-NNNNN) lo pone la base. El estado del pedido lo calcula el trigger.
//
// GET  ?fecha=YYYY-MM-DD → { sucursales: [...], emitidos: [...] }
//        sucursales: pendientes de remitir con entrega hasta esa fecha
//        emitidos:   remitos generados ese día (para reimprimir)
// POST { branch_code, item_ids: [...] } → genera el remito
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/app/api/auth/[...nextauth]/route'
import { canAccess } from '@/lib/access'
import { prisma } from '@/lib/prisma'

function rangoDia(fecha) {
  const base = fecha && /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? new Date(fecha + 'T00:00:00') : new Date()
  const ini = new Date(base); ini.setHours(0, 0, 0, 0)
  const fin = new Date(base); fin.setHours(23, 59, 59, 999)
  return { ini, fin }
}

const cantidadDeCarga = (it) => Number(it.load_quantity ?? it.confirmed_quantity ?? it.requested_quantity)
const tango = (p) => (p?.codigo_tango ? String(p.codigo_tango) : '')

// Ítems que se pueden remitir (mismo filtro en GET y POST)
const remitible = {
  item_status:     'READY_FOR_PICKUP',
  load_checked_at: { not: null },
  shipment_items:  { none: {} },
  branch_orders:   { is_active: true, status: { notIn: ['CANCELLED'] } },
}

export async function GET(request) {
  const session = await getServerSession(authOptions)
  if (!session || !canAccess(session.user.sector, 'REMITOS')) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }
  const { ini, fin } = rangoDia(new URL(request.url).searchParams.get('fecha'))

  try {
    const items = await prisma.branch_order_items.findMany({
      where: {
        ...remitible,
        branch_orders: { ...remitible.branch_orders, requested_delivery_date: { lte: fin } },
      },
      include: {
        products:      { select: { official_name: true, codigo_tango: true } },
        sectors:       { select: { code: true } },
        branch_orders: { select: { order_number: true, branch_code: true, branch_name: true, requested_delivery_date: true, priority: true } },
      },
      orderBy: [{ branch_orders: { branch_code: 'asc' } }, { products: { official_name: 'asc' } }],
    })

    const porSucursal = {}
    for (const it of items) {
      const bo = it.branch_orders
      if (!porSucursal[bo.branch_code]) {
        porSucursal[bo.branch_code] = {
          branch_code: bo.branch_code, branch_name: bo.branch_name || bo.branch_code,
          delivery_date: bo.requested_delivery_date, pedidos: [], items: [],
        }
      }
      const g = porSucursal[bo.branch_code]
      if (!g.pedidos.includes(bo.order_number)) g.pedidos.push(bo.order_number)
      if (bo.requested_delivery_date && (!g.delivery_date || bo.requested_delivery_date < g.delivery_date)) g.delivery_date = bo.requested_delivery_date
      g.items.push({
        id:                 it.id,
        product_id:         it.product_id,
        product_name:       it.products.official_name,
        codigo_tango:       tango(it.products),
        sector:             it.sectors?.code || '',
        order_number:       bo.order_number,
        requested_quantity: Number(it.requested_quantity),
        confirmed_quantity: cantidadDeCarga(it),
        unit:               it.unit,
      })
    }

    const emitidos = await prisma.shipments.findMany({
      where: { shipment_type: 'STANDARD', created_at: { gte: ini, lte: fin }, status: { not: 'CANCELLED' } },
      include: { shipment_items: { include: { products: { select: { official_name: true, codigo_tango: true } } } } },
      orderBy: { created_at: 'desc' },
    })

    return NextResponse.json({
      sucursales: Object.values(porSucursal),
      emitidos: emitidos.map(r => ({
        id: r.id, shipment_number: r.shipment_number, branch_code: r.branch_code,
        status: r.status, created_at: r.created_at, delivered_at: r.delivered_at,
        items: r.shipment_items.map(i => ({
          id:                 i.id,
          product_name:       i.products?.official_name || '',
          codigo_tango:       tango(i.products),
          confirmed_quantity: Number(i.quantity_shipped),
          unit:               i.unit,
        })),
      })),
    })
  } catch (error) {
    console.error('Error cargando remitos:', error)
    return NextResponse.json({ error: 'Error interno' }, { status: 500 })
  }
}

export async function POST(request) {
  const session = await getServerSession(authOptions)
  if (!session || !canAccess(session.user.sector, 'REMITOS')) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }

  try {
    const { branch_code, item_ids } = await request.json()
    const ids = [...new Set((item_ids || []).filter(Boolean))]
    if (!branch_code || !ids.length) {
      return NextResponse.json({ error: 'Datos incompletos' }, { status: 400 })
    }
    const usuario = session.user.name || 'REMITOS'

    const resultado = await prisma.$transaction(async (tx) => {
      const items = await tx.branch_order_items.findMany({
        where: { id: { in: ids }, ...remitible, branch_orders: { ...remitible.branch_orders, branch_code } },
        include: { products: { select: { official_name: true, codigo_tango: true } } },
      })
      if (items.length !== ids.length) {
        return { conflicto: ids.length - items.length }
      }

      const salen = items.filter(it => cantidadDeCarga(it) > 0)
      const ceros = items.filter(it => cantidadDeCarga(it) <= 0)
      if (!salen.length) return { vacio: true }

      const sector = await tx.sectors.findUnique({ where: { code: 'DEPOSITO' }, select: { id: true } })
      const pedidos = [...new Set(salen.map(it => it.branch_order_id))]

      const remito = await tx.shipments.create({
        data: {
          shipment_number: '',                         // la base pone REM-AAAA-NNNNN
          shipment_type:   'STANDARD',
          branch_code,
          branch_order_id: pedidos.length === 1 ? pedidos[0] : null,
          from_sector_id:  sector?.id ?? null,
          status:          'IN_TRANSIT',
          dispatched_at:   new Date(),
          created_by:      usuario,
          shipment_items: {
            create: salen.map(it => ({
              branch_order_item_id: it.id,
              product_id:           it.product_id,
              quantity_shipped:     cantidadDeCarga(it),
              unit:                 it.unit,
            })),
          },
        },
        select: { id: true, shipment_number: true },
      })

      await tx.branch_order_items.updateMany({
        where: { id: { in: salen.map(it => it.id) }, item_status: 'READY_FOR_PICKUP' },
        data:  { item_status: 'DISPATCHED' },
      })
      if (ceros.length) {
        await tx.branch_order_items.updateMany({
          where: { id: { in: ceros.map(it => it.id) }, item_status: 'READY_FOR_PICKUP' },
          data:  { item_status: 'CANCELLED', confirmed_quantity: 0, item_notes: 'No se envía (cantidad 0)' },
        })
      }

      return {
        remito,
        items: salen.map(it => ({
          product_name:       it.products.official_name,
          codigo_tango:       tango(it.products),
          confirmed_quantity: cantidadDeCarga(it),
          unit:               it.unit,
        })),
        sin_cantidad: ceros.length,
      }
    })

    if (resultado.conflicto) {
      return NextResponse.json({ error: `${resultado.conflicto} ítem(s) ya no se pueden remitir (otra pantalla o ya salieron). Recargá.` }, { status: 409 })
    }
    if (resultado.vacio) {
      return NextResponse.json({ error: 'Todos los ítems tienen cantidad 0' }, { status: 400 })
    }
    return NextResponse.json({
      ok: true,
      shipment_id:     resultado.remito.id,
      shipment_number: resultado.remito.shipment_number,
      items:           resultado.items,
      sin_cantidad:    resultado.sin_cantidad,
    })
  } catch (error) {
    if (error?.code === 'P2002') {
      return NextResponse.json({ error: 'Algún ítem ya salió en otro remito. Recargá.' }, { status: 409 })
    }
    console.error('Error generando remito:', error)
    return NextResponse.json({ error: 'Error al generar remito' }, { status: 500 })
  }
}
