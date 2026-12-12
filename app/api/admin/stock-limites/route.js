// app/api/admin/stock-limites/route.js
// PATCH → fija el mínimo (punto de alerta / reorder_point) o el máximo (max_stock)
// de un producto en un sector. Los límites viven en operations.stock, una fila por
// (sector, producto). Si el producto todavía no tiene fila de stock en ese sector,
// se crea con quantity 0 y SIN last_movement_type / last_updated: así se distingue
// de un stock contado y no dispara alertas hasta que alguien lo cuente.
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/app/api/auth/[...nextauth]/route'
import { canAccess } from '@/lib/access'
import { prisma } from '@/lib/prisma'
import { Prisma } from '@prisma/client'

const CAMPOS = { reorder_point: 'reorder_point', max_stock: 'max_stock', min_stock: 'min_stock' }
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function PATCH(request) {
  const session = await getServerSession(authOptions)
  if (!session || !canAccess(session.user?.sector, 'ADMIN')) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }

  let body
  try { body = await request.json() } catch { return NextResponse.json({ error: 'JSON inválido' }, { status: 400 }) }

  const sectorId  = parseInt(body?.sector_id, 10)
  const productId = String(body?.product_id || '')
  const columna   = CAMPOS[body?.campo]
  const crudo     = body?.valor

  if (!Number.isInteger(sectorId) || sectorId <= 0) return NextResponse.json({ error: 'sector_id inválido' }, { status: 400 })
  if (!UUID_RE.test(productId))                     return NextResponse.json({ error: 'product_id inválido' }, { status: 400 })
  if (!columna)                                     return NextResponse.json({ error: 'campo inválido' }, { status: 400 })

  // valor vacío / null → borra el límite
  let valor = null
  if (crudo !== null && crudo !== undefined && String(crudo).trim() !== '') {
    valor = Number(String(crudo).replace(',', '.'))
    if (!Number.isFinite(valor) || valor < 0 || valor > 9999999) {
      return NextResponse.json({ error: 'El valor tiene que ser un número entre 0 y 9.999.999' }, { status: 400 })
    }
    valor = Math.round(valor * 1000) / 1000
  }

  try {
    const col = Prisma.raw(columna) // whitelisted arriba
    const filas = await prisma.$queryRaw`
      INSERT INTO operations.stock (sector_id, product_id, quantity, unit, ${col}, last_updated, last_movement_type)
      SELECT ${sectorId}::integer, p.id, 0, p.base_unit, ${valor}::numeric, NULL, NULL
        FROM core.products p
       WHERE p.id = ${productId}::uuid
      ON CONFLICT (sector_id, product_id) DO UPDATE SET ${col} = EXCLUDED.${col}
      RETURNING sector_id, product_id, reorder_point, min_stock, max_stock
    `
    if (!filas.length) return NextResponse.json({ error: 'Producto inexistente' }, { status: 404 })

    const f = filas[0]
    const num = v => (v == null ? null : Number(v))
    return NextResponse.json({
      ok: true,
      sector_id: f.sector_id,
      product_id: f.product_id,
      reorder_point: num(f.reorder_point),
      min_stock: num(f.min_stock),
      max_stock: num(f.max_stock),
    })
  } catch (err) {
    console.error('[PATCH /api/admin/stock-limites]', err.message)
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
