// app/api/sucursales/remitos/route.js
// "Remitos en tránsito" de la sucursal (paso 22, A2).
// La sucursal no toca el remito; cuando llega el camión lo acepta cargando
// lo recibido en buen estado y lo dañado. El trigger sync_branch_stock_on_receipt
// suma quantity_received (solo lo bueno) al stock de la sucursal.
//
// GET  ?branch=XXX (solo admin)  → { en_transito: [...], recibidos: [...] }
// POST { shipment_id, items: [{ id, recibido, danado }], branch_code? }
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { resolveBranch } from '@/lib/branchSession'
import { cantidadValida } from '@/lib/confirmarItems'

const PENDIENTES = ['PRINTED', 'IN_TRANSIT']

const formato = (r) => ({
  id: r.id, shipment_number: r.shipment_number, status: r.status,
  dispatched_at: r.dispatched_at || r.created_at, delivered_at: r.delivered_at,
  items: r.shipment_items.map(i => ({
    id:               i.id,
    product_name:     i.products?.official_name || '',
    quantity_shipped: Number(i.quantity_shipped),
    quantity_received: i.quantity_received != null ? Number(i.quantity_received) : null,
    damaged_quantity: i.damaged_quantity != null ? Number(i.damaged_quantity) : 0,
    unit:             i.unit,
  })),
})

const incluir = { shipment_items: { include: { products: { select: { official_name: true } } }, orderBy: { created_at: 'asc' } } }

export async function GET(request) {
  const ctx = await resolveBranch(new URL(request.url).searchParams.get('branch'))
  if (ctx.error) return ctx.error
  const { branchCode } = ctx

  try {
    const hace7 = new Date(); hace7.setDate(hace7.getDate() - 7)
    const [enTransito, recibidos] = await Promise.all([
      prisma.shipments.findMany({
        where: { branch_code: branchCode, shipment_type: 'STANDARD', status: { in: PENDIENTES } },
        include: incluir, orderBy: { created_at: 'asc' },
      }),
      prisma.shipments.findMany({
        where: { branch_code: branchCode, shipment_type: 'STANDARD', status: 'DELIVERED', delivered_at: { gte: hace7 } },
        include: incluir, orderBy: { delivered_at: 'desc' }, take: 10,
      }),
    ])
    return NextResponse.json({ en_transito: enTransito.map(formato), recibidos: recibidos.map(formato) })
  } catch (error) {
    console.error('[GET /api/sucursales/remitos]', error)
    return NextResponse.json({ error: 'Error interno' }, { status: 500 })
  }
}

export async function POST(request) {
  let body
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 }) }
  const ctx = await resolveBranch(body?.branch_code)
  if (ctx.error) return ctx.error
  const { session, branchCode } = ctx

  const { shipment_id, items } = body
  if (!shipment_id) return NextResponse.json({ error: 'Falta el remito' }, { status: 400 })
  const porId = new Map((items || []).map(i => [i.id, i]))

  try {
    const r = await prisma.$transaction(async (tx) => {
      // Tomar el remito: si otra pantalla ya lo aceptó, no hace nada
      const tomado = await tx.shipments.updateMany({
        where: { id: shipment_id, branch_code: branchCode, shipment_type: 'STANDARD', status: { in: PENDIENTES } },
        data:  { status: 'DELIVERED', delivered_at: new Date(), updated_at: new Date() },
      })
      if (tomado.count !== 1) return { conflicto: true }

      const lineas = await tx.shipment_items.findMany({ where: { shipment_id } })
      let diferencias = 0
      for (const l of lineas) {
        const enviado = Number(l.quantity_shipped)
        const dato    = porId.get(l.id) || {}
        let bueno  = cantidadValida(dato.recibido)
        let danado = cantidadValida(dato.danado)
        if (bueno === undefined || danado === undefined) throw new Error('CANTIDAD_INVALIDA')
        if (danado === null) danado = 0
        if (bueno === null) bueno = Math.max(0, enviado - danado)
        const faltante = enviado - bueno - danado
        if (bueno !== enviado) diferencias++

        const notas = []
        if (danado > 0)   notas.push(`Dañado: ${danado}`)
        if (faltante > 0) notas.push(`Faltó: ${faltante}`)
        if (faltante < 0) notas.push(`Sobró: ${-faltante}`)

        await tx.shipment_items.update({
          where: { id: l.id },
          data:  {
            quantity_received: bueno,          // el trigger suma esto al stock de la sucursal
            damaged_quantity:  danado,
            ...(notas.length && { notes: notas.join(' · ') }),
          },
        })
      }

      const itemIds = lineas.map(l => l.branch_order_item_id).filter(Boolean)
      if (itemIds.length) {
        await tx.branch_order_items.updateMany({
          where: { id: { in: itemIds }, item_status: 'DISPATCHED' },
          data:  { item_status: 'DELIVERED' },
        })
      }
      return { lineas: lineas.length, diferencias }
    })

    if (r.conflicto) {
      return NextResponse.json({ error: 'Ese remito ya fue recibido o no es de esta sucursal' }, { status: 409 })
    }
    return NextResponse.json({ ok: true, ...r, recibido_por: session.user.name })
  } catch (error) {
    if (error?.message === 'CANTIDAD_INVALIDA') {
      return NextResponse.json({ error: 'Hay una cantidad inválida' }, { status: 400 })
    }
    console.error('[POST /api/sucursales/remitos]', error)
    return NextResponse.json({ error: 'Error al recibir el remito' }, { status: 500 })
  }
}
