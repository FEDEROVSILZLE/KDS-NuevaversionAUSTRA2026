// app/api/fabrica/marcar/route.js
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/app/api/auth/[...nextauth]/route'
import { canAccess } from '@/lib/access'
import { prisma } from '@/lib/prisma'
import { marcarItemDeSector } from '@/lib/confirmarItems'

export async function PATCH(request) {
  const session = await getServerSession(authOptions)
  if (!session || !canAccess(session.user.sector, 'FABRICA')) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }

  try {
    const { item_id, marcado, cantidad } = await request.json()
    if (!item_id) return NextResponse.json({ error: 'item_id requerido' }, { status: 400 })
    // Solo ítems de FABRICA que sigan pendientes (lib/confirmarItems.js, pendiente A4)
    const r = await marcarItemDeSector({ sectorCode: 'FABRICA', item_id, marcado, cantidad })
    return NextResponse.json(r.body, { status: r.status })
  } catch (error) {
    console.error('Error marcando item FABRICA:', error)
    return NextResponse.json({ error: 'Error interno' }, { status: 500 })
  }
}
