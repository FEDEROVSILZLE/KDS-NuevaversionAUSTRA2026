// app/api/admin/productos/porcion/route.js
// PATCH → fija el peso de una porción (core.products.fraction_weight_kg) que usa
// Fraccionado para partir el bulk. Es un dato operativo, así que se guarda directo
// (no pasa por los cambios pendientes del catálogo). valor vacío/null → lo borra.
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/app/api/auth/[...nextauth]/route'
import { canAccess } from '@/lib/access'
import { prisma } from '@/lib/prisma'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function PATCH(request) {
  const session = await getServerSession(authOptions)
  if (!session || !canAccess(session.user?.sector, 'ADMIN')) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }

  let body
  try { body = await request.json() } catch { return NextResponse.json({ error: 'JSON inválido' }, { status: 400 }) }

  const productId = String(body?.product_id || '')
  if (!UUID_RE.test(productId)) return NextResponse.json({ error: 'product_id inválido' }, { status: 400 })

  let valor = null
  const crudo = body?.valor
  if (crudo !== null && crudo !== undefined && String(crudo).trim() !== '') {
    valor = Number(String(crudo).replace(',', '.'))
    if (!Number.isFinite(valor) || valor <= 0 || valor > 9999) {
      return NextResponse.json({ error: 'La porción tiene que ser un número mayor a 0' }, { status: 400 })
    }
    valor = Math.round(valor * 1000) / 1000
  }

  try {
    const filas = await prisma.$queryRaw`
      UPDATE core.products
         SET fraction_weight_kg = ${valor}::numeric, updated_at = NOW()
       WHERE id = ${productId}::uuid
      RETURNING fraction_weight_kg
    `
    if (!filas.length) return NextResponse.json({ error: 'Producto inexistente' }, { status: 404 })
    const v = filas[0].fraction_weight_kg
    return NextResponse.json({ ok: true, product_id: productId, porcion_kg: v == null ? null : Number(v) })
  } catch (err) {
    console.error('[PATCH /api/admin/productos/porcion]', err.message)
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
