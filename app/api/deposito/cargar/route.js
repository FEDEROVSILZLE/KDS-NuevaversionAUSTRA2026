// app/api/deposito/cargar/route.js
// "Para cargar" de Depósito (paso 22): lo que preparan Fábrica y Fraccionado para las
// sucursales. Depósito lo controla al subir al camión (OK de carga) y recién ahí pasa a Remitos.
//
// GET ?fecha=YYYY-MM-DD → pedidos con entrega hasta esa fecha
//   listos:      confirmados por Fábrica/Fraccionado, sin OK de carga
//   en_proceso:  todavía pendientes en Fábrica/Fraccionado (solo para ver; se puede "No se envía")
// POST { cargas: [{ item_id, cantidad }] } → OK de carga
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/app/api/auth/[...nextauth]/route'
import { canAccess } from '@/lib/access'
import { prisma } from '@/lib/prisma'
import { cantidadValida } from '@/lib/confirmarItems'

const SECTORES = ['FABRICA', 'FRACCIONADO']

function finDelDia(fecha) {
  if (fecha && /^\d{4}-\d{2}-\d{2}$/.test(fecha)) return new Date(fecha + 'T23:59:59')
  const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(23, 59, 59, 0); return d
}

export async function GET(request) {
  const session = await getServerSession(authOptions)
  if (!session || !canAccess(session.user.sector, 'DEPOSITO')) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }
  const fecha = new URL(request.url).searchParams.get('fecha')

  try {
    const items = await prisma.branch_order_items.findMany({
      where: {
        sectors: { is: { code: { in: SECTORES } } },
        OR: [
          { item_status: 'READY_FOR_PICKUP', load_checked_at: null },
          { item_status: { in: ['PENDING_CONFIRMATION', 'IN_PRODUCTION'] } },
        ],
        shipment_items: { none: {} },
        branch_orders: {
          is_active: true,
          status: { notIn: ['CANCELLED', 'DELIVERED'] },
          requested_delivery_date: { lte: finDelDia(fecha) },
        },
      },
      include: {
        products:      { select: { official_name: true } },
        sectors:       { select: { code: true } },
        branch_orders: { select: { order_number: true, branch_code: true, branch_name: true, requested_delivery_date: true } },
      },
      orderBy: [{ branch_orders: { branch_code: 'asc' } }, { products: { official_name: 'asc' } }],
    })

    const porSucursal = {}
    for (const it of items) {
      const bo = it.branch_orders
      if (!porSucursal[bo.branch_code]) {
        porSucursal[bo.branch_code] = { branch_code: bo.branch_code, branch_name: bo.branch_name || bo.branch_code, items: [] }
      }
      porSucursal[bo.branch_code].items.push({
        id:                 it.id,
        product_name:       it.products.official_name,
        sector:             it.sectors?.code || '',
        listo:              it.item_status === 'READY_FOR_PICKUP',
        item_status:        it.item_status,
        requested_quantity: Number(it.requested_quantity),
        confirmed_quantity: it.confirmed_quantity != null ? Number(it.confirmed_quantity) : null,
        unit:               it.unit,
        order_number:       bo.order_number,
        delivery_date:      bo.requested_delivery_date,
      })
    }
    return NextResponse.json(Object.values(porSucursal))
  } catch (error) {
    console.error('Error cargando Para cargar:', error)
    return NextResponse.json({ error: 'Error interno' }, { status: 500 })
  }
}

export async function POST(request) {
  const session = await getServerSession(authOptions)
  if (!session || !canAccess(session.user.sector, 'DEPOSITO')) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }
  try {
    const { cargas } = await request.json()
    const lista = (cargas || []).filter(c => c?.item_id)
    if (!lista.length) return NextResponse.json({ error: 'Sin ítems' }, { status: 400 })

    const usuario = session.user.name || 'DEPOSITO'
    let cargados = 0
    const rechazados = []

    await prisma.$transaction(async (tx) => {
      for (const c of lista) {
        let cant = cantidadValida(c.cantidad)
        if (cant === undefined) { rechazados.push(c.item_id); continue }
        if (cant === null) {
          const it = await tx.branch_order_items.findUnique({ where: { id: c.item_id }, select: { confirmed_quantity: true, requested_quantity: true } })
          cant = it ? Number(it.confirmed_quantity ?? it.requested_quantity) : 0
        }
        const r = await tx.branch_order_items.updateMany({
          where: {
            id:              c.item_id,
            item_status:     'READY_FOR_PICKUP',
            load_checked_at: null,
            sectors:         { is: { code: { in: SECTORES } } },
          },
          data: { load_checked_at: new Date(), load_checked_by: usuario, load_quantity: cant },
        })
        if (r.count === 1) cargados++
        else rechazados.push(c.item_id)
      }
    })

    return NextResponse.json({ ok: true, cargados, rechazados: rechazados.length })
  } catch (error) {
    console.error('Error en OK de carga:', error)
    return NextResponse.json({ error: 'Error al cargar' }, { status: 500 })
  }
}
