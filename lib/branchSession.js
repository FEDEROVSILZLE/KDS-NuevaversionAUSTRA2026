// lib/branchSession.js
// Resuelve para qué sucursal se está operando en las APIs de /sucursales.
// - Usuario sucursal: siempre la suya (lo que mande el front se ignora).
// - ADMIN: la que elija (?branch= o body.branch_code), validada contra sector_users.
// - Cualquier otro sector: sin acceso.
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/app/api/auth/[...nextauth]/route'
import { prisma } from '@/lib/prisma'
import { isAdmin, isBranch } from '@/lib/access'

export async function resolveBranch(requestedCode) {
  const session = await getServerSession(authOptions)
  const sector = session?.user?.sector
  if (!sector) {
    return { error: NextResponse.json({ error: 'No autenticado' }, { status: 401 }) }
  }

  if (isBranch(sector)) {
    return { session, branchCode: sector, branchName: session.user.name }
  }

  if (isAdmin(sector)) {
    if (!requestedCode) {
      return { error: NextResponse.json({ error: 'Elegí una sucursal' }, { status: 400 }) }
    }
    const rows = await prisma.$queryRaw`
      SELECT sector_code, sector_name FROM public.sector_users
      WHERE sector_code = ${requestedCode} AND is_active = true
      LIMIT 1
    `
    if (!rows.length || !isBranch(rows[0].sector_code)) {
      return { error: NextResponse.json({ error: 'Sucursal inválida' }, { status: 400 }) }
    }
    return { session, branchCode: rows[0].sector_code, branchName: rows[0].sector_name }
  }

  return { error: NextResponse.json({ error: 'No autorizado' }, { status: 403 }) }
}
