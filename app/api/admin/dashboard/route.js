// app/api/admin/dashboard/route.js
// Dashboard de Admin. Consulta directo las tablas (antes dependía de vistas
// operations.executive_dashboard / daily_production_report / view_shipments_dashboard /
// recent_stock_movements, que no existen en la base actual).
// Cada bloque se consulta por separado: si uno falla, el resto igual se muestra.
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/app/api/auth/[...nextauth]/route'
import { canAccess } from '@/lib/access'
import { prisma } from '@/lib/prisma'

const TZ = 'America/Argentina/Buenos_Aires'

function serialize(rows) {
  return JSON.parse(JSON.stringify(rows, (_, v) =>
    typeof v === 'bigint' ? Number(v) :
    (v && v.constructor?.name === 'Decimal') ? Number(v) : v
  ))
}

async function intentar(nombre, consulta, errores) {
  try {
    return serialize(await consulta())
  } catch (err) {
    console.error(`[GET /api/admin/dashboard] ${nombre}:`, err.message)
    errores.push(`${nombre}: ${err.message}`)
    return []
  }
}

export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session || !canAccess(session.user?.sector, 'ADMIN')) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

  const errores = []

  // ── KPIs del día (fecha de Buenos Aires) ────────────────────────────────────
  const kpis = await intentar('kpis', () => prisma.$queryRaw`
    WITH hoy AS (SELECT (NOW() AT TIME ZONE ${TZ})::date AS d)
    SELECT 'Pedidos de sucursal hoy' AS metrica, COUNT(*)::int AS valor, 1 AS orden
      FROM operations.branch_orders bo, hoy
     WHERE (bo.created_at AT TIME ZONE ${TZ})::date = hoy.d
       AND COALESCE(bo.is_active, true)
    UNION ALL
    SELECT 'Órdenes internas hoy', COUNT(*)::int, 2
      FROM operations.orders o, hoy
     WHERE (o.created_at AT TIME ZONE ${TZ})::date = hoy.d
       AND COALESCE(o.is_active, true)
    UNION ALL
    SELECT 'Ítems pendientes', COUNT(*)::int, 3
      FROM operations.order_items oi
      JOIN operations.orders o ON o.id = oi.order_id
     WHERE COALESCE(o.is_active, true)
       AND oi.item_status::text IN ('PENDING_CONFIRMATION', 'CONFIRMED_PARTIAL', 'IN_PRODUCTION')
    UNION ALL
    SELECT 'Ítems producidos hoy', COUNT(*)::int, 4
      FROM operations.order_items oi, hoy
     WHERE (oi.production_completed_at AT TIME ZONE ${TZ})::date = hoy.d
    UNION ALL
    SELECT 'Remitos en tránsito', COUNT(*)::int, 5
      FROM operations.shipments sh
     WHERE sh.status::text = 'IN_TRANSIT'
    UNION ALL
    SELECT 'Productos bajo mínimo', COUNT(*)::int, 6
      FROM operations.stock st
     WHERE st.reorder_point IS NOT NULL
       AND st.last_movement_type IS NOT NULL
       AND st.quantity <= st.reorder_point
    ORDER BY orden
  `, errores)

  // ── Producción últimos 30 días, por día y sector que produjo ────────────────
  const produccion = await intentar('produccion', () => prisma.$queryRaw`
    SELECT
      to_char((oi.production_completed_at AT TIME ZONE ${TZ})::date, 'YYYY-MM-DD') AS fecha,
      s.name                                       AS sector,
      COUNT(DISTINCT oi.order_id)::int             AS ordenes_completadas,
      COUNT(*)::int                                AS items_producidos,
      SUM(COALESCE(oi.produced_quantity, oi.confirmed_quantity, 0)) AS cantidad_total,
      AVG(EXTRACT(EPOCH FROM (oi.production_completed_at - oi.production_started_at)) / 60)
        FILTER (WHERE oi.production_started_at IS NOT NULL) AS minutos_promedio_produccion
    FROM operations.order_items oi
    JOIN operations.orders o ON o.id = oi.order_id
    JOIN core.sectors s      ON s.id = o.to_sector_id
    WHERE oi.production_completed_at >= NOW() - INTERVAL '30 days'
    GROUP BY 1, 2
    ORDER BY 1 DESC, 2 ASC
  `, errores)

  // ── Remitos de los últimos 7 días (o en tránsito) ───────────────────────────
  const remitos = await intentar('remitos', () => prisma.$queryRaw`
    SELECT
      sh.shipment_number,
      sh.shipment_type::text AS shipment_type,
      sh.status::text        AS status,
      sh.branch_code,
      bo.branch_name,
      s.name                 AS from_sector,
      (SELECT COUNT(*)::int FROM operations.shipment_items si WHERE si.shipment_id = sh.id) AS total_items,
      sh.dispatched_at,
      sh.delivered_at,
      CASE WHEN sh.delivered_at IS NOT NULL AND sh.dispatched_at IS NOT NULL
           THEN EXTRACT(EPOCH FROM (sh.delivered_at - sh.dispatched_at)) / 3600 END AS delivery_hours,
      sh.driver_name
    FROM operations.shipments sh
    LEFT JOIN operations.branch_orders bo ON bo.id = sh.branch_order_id
    LEFT JOIN core.sectors s              ON s.id  = sh.from_sector_id
    WHERE sh.dispatched_at >= NOW() - INTERVAL '7 days'
       OR sh.status::text = 'IN_TRANSIT'
    ORDER BY sh.dispatched_at DESC NULLS LAST
    LIMIT 50
  `, errores)

  // ── Movimientos de stock de las últimas 24 hs ───────────────────────────────
  const stockMovimientos = await intentar('movimientos', () => prisma.$queryRaw`
    SELECT
      sm.created_at,
      s.name                AS sector,
      p.official_name       AS producto,
      sm.movement_type::text AS tipo_movimiento,
      sm.quantity           AS cantidad,
      sm.unit               AS unidad,
      sm.stock_before       AS stock_antes,
      sm.stock_after        AS stock_despues,
      sm.created_by         AS usuario
    FROM operations.stock_movements sm
    JOIN core.sectors  s ON s.id = sm.sector_id
    JOIN core.products p ON p.id = sm.product_id
    WHERE sm.created_at >= NOW() - INTERVAL '24 hours'
    ORDER BY sm.created_at DESC
    LIMIT 30
  `, errores)

  // Si fallaron todos los bloques, devolvemos error; si no, mostramos lo que haya.
  if (errores.length === 4) {
    return NextResponse.json({ error: errores.join(' · ') }, { status: 500 })
  }

  return NextResponse.json({
    kpis,
    produccion,
    remitos,
    stockMovimientos,
    errores,
    generado_at: new Date().toISOString(),
  })
}
