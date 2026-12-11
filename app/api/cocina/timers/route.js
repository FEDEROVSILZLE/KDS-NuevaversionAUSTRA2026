// app/api/cocina/timers/route.js
// Temporizadores de cocción de Cocina (paso 18).
//   GET  → temporizadores de los ítems activos + tiempos de cocción por producto + hora del servidor
//   POST { item_id, action: 'start' | 'pause' | 'stop' } → ▶ / ⏸ / ⏹
//   PUT  { product_id, minutes, alarm_before_minutes? } → tiempo de cocción del producto (minutes vacío = borrar)
// El tiempo lo cuenta el servidor (operations.v_cooking_timers), así todas las tablets ven lo mismo.
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/app/api/auth/[...nextauth]/route'
import { canAccess } from '@/lib/access'
import { prisma } from '@/lib/prisma'

const num = v => (v === null || v === undefined ? null : Number(v))

const mapTimer = t => ({
  order_item_id:        t.order_item_id,
  product_id:           t.product_id,
  status:               t.status,
  elapsed_seconds:      num(t.elapsed_seconds) ?? 0,
  limit_minutes:        num(t.limit_minutes),
  alarm_before_minutes: num(t.alarm_before_minutes),
})

async function sesionCocina() {
  const session = await getServerSession(authOptions)
  if (!session || !canAccess(session.user?.sector, 'COCINA')) return null
  return session
}

export async function GET() {
  const session = await sesionCocina()
  if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

  try {
    const [timers, tiempos] = await Promise.all([
      prisma.$queryRaw`
        SELECT t.*
        FROM operations.v_cooking_timers t
        JOIN operations.order_items oi ON oi.id = t.order_item_id
        WHERE oi.item_status::text IN ('PENDING_CONFIRMATION', 'IN_PRODUCTION', 'READY_FOR_PICKUP')`,
      prisma.$queryRaw`SELECT product_id, minutes, alarm_before_minutes FROM operations.cooking_times`,
    ])
    return NextResponse.json({
      server_now: Date.now(),
      timers: timers.map(mapTimer),
      tiempos: Object.fromEntries(tiempos.map(r => [r.product_id, {
        minutes: num(r.minutes),
        alarm_before_minutes: num(r.alarm_before_minutes),
      }])),
    })
  } catch (error) {
    console.error('Error GET /api/cocina/timers:', error)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

export async function POST(request) {
  const session = await sesionCocina()
  if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

  try {
    const { item_id, action } = await request.json()
    if (!item_id || !['start', 'pause', 'stop'].includes(action)) {
      return NextResponse.json({ error: 'item_id y action (start, pause o stop) requeridos' }, { status: 400 })
    }
    const usuario = session.user?.name || 'COCINA'
    const rows = await prisma.$queryRaw`
      SELECT * FROM operations.cooking_timer_action(${item_id}::uuid, ${action}, ${usuario})`
    return NextResponse.json({ ok: true, timer: rows[0] ? mapTimer(rows[0]) : null })
  } catch (error) {
    console.error('Error POST /api/cocina/timers:', error)
    // Los errores de la función (ítem inexistente, pausa sin iniciar) vienen con mensaje legible
    const msg = error?.meta?.message || error.message
    return NextResponse.json({ error: msg }, { status: 400 })
  }
}

export async function PUT(request) {
  const session = await sesionCocina()
  if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

  try {
    const { product_id, minutes, alarm_before_minutes } = await request.json()
    if (!product_id) return NextResponse.json({ error: 'product_id requerido' }, { status: 400 })
    const usuario = session.user?.name || 'COCINA'
    const min = minutes === '' || minutes === null || minutes === undefined ? null : Number(minutes)

    if (min === null || min === 0) {
      await prisma.$executeRaw`DELETE FROM operations.cooking_times WHERE product_id = ${product_id}::uuid`
      return NextResponse.json({ ok: true, borrado: true })
    }
    if (!Number.isFinite(min) || min < 0 || min > 1440) {
      return NextResponse.json({ error: 'Minutos inválidos' }, { status: 400 })
    }
    const aviso = alarm_before_minutes === undefined || alarm_before_minutes === null || alarm_before_minutes === ''
      ? null : Number(alarm_before_minutes)

    await prisma.$executeRaw`
      INSERT INTO operations.cooking_times (product_id, minutes, alarm_before_minutes, updated_by, updated_at)
      VALUES (${product_id}::uuid, ${min}, COALESCE(${aviso}::numeric, 5), ${usuario}, NOW())
      ON CONFLICT (product_id) DO UPDATE SET
        minutes = EXCLUDED.minutes,
        alarm_before_minutes = COALESCE(${aviso}::numeric, operations.cooking_times.alarm_before_minutes),
        updated_by = EXCLUDED.updated_by,
        updated_at = NOW()`
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Error PUT /api/cocina/timers:', error)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}
