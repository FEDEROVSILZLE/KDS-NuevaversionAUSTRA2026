// app/api/fraccionado/bulk/route.js
// GET  → lotes bulk pendientes de fraccionar
// POST → ejecutar fraccionamiento de un lote (parcial o total)

import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/app/api/auth/[...nextauth]/route'
import { canAccess } from '@/lib/access'
import { prisma } from '@/lib/prisma'
import { esRellenoEmpanada } from '@/lib/rellenos'

export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session || !canAccess(session.user.sector, 'FRACCIONADO')) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }

  try {
    // El trigger generate_lots_after_production_confirm crea el bulk en el sector que lo
    // produjo (COCINA), y los restos de un fraccionamiento heredan ese sector. Se leen los
    // lotes de COCINA y de FRACCIONADO (por si en algún momento se mueven allá).
    const sectores = await prisma.sectors.findMany({
      where: { code: { in: ['COCINA', 'FRACCIONADO'] } },
      select: { id: true },
    })

    // Lotes bulk pendientes de fraccionar
    const todos = await prisma.stock_lots.findMany({
      where: {
        sector_id:        { in: sectores.map(x => x.id) },
        is_bulk_remainder: true,
        is_consumed:       false,
        expires_at:        { gte: new Date() },
      },
      include: {
        products: {
          select: {
            id: true, official_name: true, base_unit: true, sub_condition: true,
            fraction_weight_kg: true, fraction_target_product_id: true,
          },
        },
      },
      orderBy: [{ expires_at: 'asc' }, { produced_at: 'asc' }], // primero los que vencen antes
    })

    // Los rellenos de empanada son para Armado, no se fraccionan
    const lotes = todos.filter(l => !esRellenoEmpanada(l.products.official_name, l.products.sub_condition))

    // Producto en el que se fracciona cada bulk (ej. 4 QUESOS → FRACC. SALSA 4 QUESOS 2KG)
    const idsDestino = [...new Set(lotes.map(l => l.products.fraction_target_product_id).filter(Boolean))]
    const destinos = idsDestino.length
      ? await prisma.products.findMany({ where: { id: { in: idsDestino } }, select: { id: true, official_name: true, base_unit: true } })
      : []
    const destinoDe = new Map(destinos.map(d => [d.id, d]))

    return NextResponse.json(
      lotes.map(lot => ({
        id:                 lot.id,
        product_id:         lot.product_id,
        product_name:       lot.products.official_name,
        unit:               lot.unit,
        quantity_kg:        Number(lot.quantity_kg),
        produced_at:        lot.produced_at,
        // produced_at es DATE: el día de la semana se toma en UTC para no correrlo de día.
        // 0 = lunes … 6 = domingo (para el color de la etiqueta del día)
        dia_semana:         (new Date(lot.produced_at).getUTCDay() + 6) % 7,
        tray_number:        lot.tray_number ?? null,
        expires_at:         lot.expires_at,
        fraction_weight_kg: lot.products.fraction_weight_kg
          ? Number(lot.products.fraction_weight_kg) : null,
        destino: (() => {
          const d = destinoDe.get(lot.products.fraction_target_product_id)
          return d ? { id: d.id, nombre: d.official_name, unidad: d.base_unit } : null
        })(),
        porciones_posibles: lot.products.fraction_weight_kg
          ? Math.floor(Number(lot.quantity_kg) / Number(lot.products.fraction_weight_kg))
          : null,
        dias_restantes: Math.ceil(
          (new Date(lot.expires_at) - new Date()) / (1000 * 60 * 60 * 24)
        ),
      }))
    )
  } catch (error) {
    console.error('Error cargando bulk:', error)
    return NextResponse.json({ error: 'Error interno' }, { status: 500 })
  }
}

export async function POST(request) {
  const session = await getServerSession(authOptions)
  if (!session || !canAccess(session.user.sector, 'FRACCIONADO')) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }

  try {
    const { lot_id, kg_a_fraccionar } = await request.json()

    if (!lot_id || !kg_a_fraccionar || kg_a_fraccionar <= 0) {
      return NextResponse.json({ error: 'Datos incompletos' }, { status: 400 })
    }

    // Obtener el lote y el producto
    const lot = await prisma.stock_lots.findUnique({
      where: { id: lot_id },
      include: { products: true },
    })

    if (!lot) return NextResponse.json({ error: 'Lote no encontrado' }, { status: 404 })
    if (lot.is_consumed) return NextResponse.json({ error: 'Lote ya consumido' }, { status: 400 })
    if (!lot.products.fraction_target_product_id) {
      return NextResponse.json({ error: `Falta definir en qué se fracciona ${lot.products.official_name} (Admin → Catálogo)` }, { status: 400 })
    }
    if (!lot.products.fraction_weight_kg) {
      return NextResponse.json({ error: `Falta definir los kg por unidad de ${lot.products.official_name} (Admin → Catálogo)` }, { status: 400 })
    }
    const destino = await prisma.products.findUnique({
      where: { id: lot.products.fraction_target_product_id },
      select: { id: true, official_name: true, base_unit: true },
    })
    if (!destino) return NextResponse.json({ error: 'El producto destino ya no existe' }, { status: 400 })
    // Las unidades fraccionadas van a la cámara de Depósito (paso 19)
    const deposito = await prisma.sectors.findUnique({ where: { code: 'DEPOSITO' }, select: { id: true } })
    if (!deposito) return NextResponse.json({ error: 'Sector DEPOSITO no configurado' }, { status: 500 })

    const kgDisponible    = Number(lot.quantity_kg)
    const fraccionPeso    = Number(lot.products.fraction_weight_kg)
    const kgAFraccionar   = Math.min(Number(kg_a_fraccionar), kgDisponible)
    const porciones       = Math.floor(kgAFraccionar / fraccionPeso)
    const kgUsado         = porciones * fraccionPeso
    const kgResto         = kgDisponible - kgUsado
    const esFraccionTotal = kgAFraccionar >= kgDisponible - 0.001

    await prisma.$transaction(async (tx) => {
      // Marcar lote original como consumido
      await tx.stock_lots.update({
        where: { id: lot_id },
        data: { is_consumed: true, consumed_at: new Date() },
      })

      // Crear las unidades del producto fraccionado (heredan fecha y vencimiento del bulk,
      // así conservan el color del día). Una fila por unidad, en Depósito.
      if (porciones > 0) {
        await tx.stock_lots.createMany({
          data: Array.from({ length: porciones }, () => ({
            sector_id:         deposito.id,
            product_id:        destino.id,
            origin_order_id:   lot.origin_order_id,
            quantity_kg:       fraccionPeso,
            unit:              destino.base_unit,
            produced_at:       lot.produced_at,
            expires_at:        lot.expires_at,
            is_bulk_remainder: false,
            created_by:        session.user.name || 'FRACCIONADO',
            notes:             `Fraccionado de ${lot.products.official_name} (lote ${lot.id})`,
          })),
        })
      }

      // Si no se fraccionó todo, crear un nuevo lote de resto
      if (kgResto > 0.001) {
        await tx.stock_lots.create({
          data: {
            sector_id:         lot.sector_id,
            product_id:        lot.product_id,
            origin_order_id:   lot.origin_order_id,
            quantity_kg:       kgResto,
            unit:              lot.unit,
            produced_at:       lot.produced_at,
            expires_at:        lot.expires_at,
            is_bulk_remainder: true,
            created_by:        session.user.name || 'FRACCIONADO',
            notes:             'Resto de fraccionamiento',
          },
        })
      }
    })

    return NextResponse.json({
      ok:        true,
      porciones,
      destino:   destino.official_name,
      kg_usado:  kgUsado,
      kg_resto:  kgResto,
      fue_total: esFraccionTotal,
    })

  } catch (error) {
    console.error('Error fraccionando:', error)
    return NextResponse.json({ error: 'Error al fraccionar' }, { status: 500 })
  }
}
