// app/api/pedidos/no-se-envia/route.js
// POST { como: 'ARMADO' | 'DEPOSITO', item_ids: [...] }
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/app/api/auth/[...nextauth]/route'
import { canAccess } from '@/lib/access'
import { marcarNoSeEnvia, SECTORES_QUE_PUEDE } from '@/lib/noSeEnvia'

export async function POST(request) {
  const session = await getServerSession(authOptions)
  try {
    const { como, item_ids } = await request.json()
    if (!SECTORES_QUE_PUEDE[como]) {
      return NextResponse.json({ error: 'Sector inválido' }, { status: 400 })
    }
    if (!session || !canAccess(session.user.sector, como)) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    }
    if (!Array.isArray(item_ids) || !item_ids.length) {
      return NextResponse.json({ error: 'Sin ítems' }, { status: 400 })
    }
    const r = await marcarNoSeEnvia({ como, item_ids, usuario: session.user.name || como })
    return NextResponse.json({ ok: true, marcados: r.marcados, rechazados: r.rechazados.length })
  } catch (error) {
    console.error('Error marcando No se envía:', error)
    return NextResponse.json({ error: 'Error al marcar' }, { status: 500 })
  }
}
