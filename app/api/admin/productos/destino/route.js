// app/api/admin/productos/destino/route.js
// PATCH { product_id, target_id | null } → define en qué producto se fracciona
// (core.products.fraction_target_product_id). Dato operativo: se guarda directo.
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
  const targetId  = body?.target_id ? String(body.target_id) : null
  if (!UUID_RE.test(productId))            return NextResponse.json({ error: 'product_id inválido' }, { status: 400 })
  if (targetId && !UUID_RE.test(targetId)) return NextResponse.json({ error: 'target_id inválido' }, { status: 400 })
  if (targetId === productId)              return NextResponse.json({ error: 'Un producto no se puede fraccionar en sí mismo' }, { status: 400 })

  try {
    const filas = await prisma.$queryRaw`
      UPDATE core.products p
         SET fraction_target_product_id = ${targetId}::uuid, updated_at = NOW()
       WHERE p.id = ${productId}::uuid
      RETURNING p.fraction_target_product_id,
                (SELECT official_name FROM core.products t WHERE t.id = p.fraction_target_product_id) AS destino_nombre
    `
    if (!filas.length) return NextResponse.json({ error: 'Producto inexistente' }, { status: 404 })
    return NextResponse.json({
      ok: true,
      product_id: productId,
      destino_id: filas[0].fraction_target_product_id,
      destino_nombre: filas[0].destino_nombre,
    })
  } catch (err) {
    console.error('[PATCH /api/admin/productos/destino]', err.message)
    const fk = /foreign key|clave for/i.test(err.message)
    return NextResponse.json({ error: fk ? 'El producto destino no existe' : err.message }, { status: fk ? 400 : 500 })
  }
}
