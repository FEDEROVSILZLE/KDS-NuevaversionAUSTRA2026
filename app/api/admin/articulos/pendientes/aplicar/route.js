// app/api/admin/articulos/pendientes/aplicar/route.js
// POST → aplica TODOS los PENDING en transacciones individuales atómicas
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/app/api/auth/[...nextauth]/route'
import { canAccess } from '@/lib/access'
import { applyPendingProductChanges } from '@/lib/applyPendingProductChanges'


export async function POST() {
  const session = await getServerSession(authOptions)
  if (!session || !canAccess(session.user?.sector, 'ADMIN')) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

  try {
    const result = await applyPendingProductChanges()
    return NextResponse.json({ ok: true, ...result })
  } catch (err) {
    console.error('[POST /api/admin/articulos/pendientes/aplicar]', err.message)
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
