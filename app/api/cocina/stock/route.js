import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/app/api/auth/[...nextauth]/route'
import { canAccess } from '@/lib/access'
import { prisma } from '@/lib/prisma'

// Stock que le importa a Cocina:
//   - INSUMO : lo que Depósito le entrega a Cocina (flujo ENTREGA → COCINA)
//   - PRODUCE: lo que Cocina produce y va a Depósito (flujo PRODUCCION COCINA →)
// El stock es el de Depósito (es el único que se cuenta).
export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session || !canAccess(session.user.sector, 'COCINA')) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }

  try {
    const filas = await prisma.$queryRaw`
      WITH sec AS (
        SELECT (SELECT id FROM core.sectors WHERE code = 'COCINA')   AS cocina,
               (SELECT id FROM core.sectors WHERE code = 'DEPOSITO') AS deposito
      ),
      prods AS (
        SELECT f.product_id,
               bool_or(f.flow_type = 'ENTREGA'    AND f.to_sector_id   = sec.cocina) AS es_insumo,
               bool_or(f.flow_type = 'PRODUCCION' AND f.from_sector_id = sec.cocina) AS es_produce
        FROM core.product_sector_flows f, sec
        WHERE f.is_active
          AND (f.to_sector_id = sec.cocina OR f.from_sector_id = sec.cocina)
        GROUP BY f.product_id
      ),
      hoy AS (
        SELECT sm.product_id,
               SUM(ABS(sm.quantity)) FILTER (WHERE m.kind = 'RETIRO'     AND m.to_sector_id   = sec.cocina) AS retirado,
               SUM(ABS(sm.quantity)) FILTER (WHERE m.kind = 'DEVOLUCION' AND m.from_sector_id = sec.cocina) AS devuelto,
               SUM(ABS(sm.quantity)) FILTER (WHERE m.kind = 'PRODUCCION' AND m.from_sector_id = sec.cocina) AS producido
        FROM operations.internal_movements m
        JOIN operations.stock_movements sm ON sm.reference_id = m.id AND sm.reference_type = 'mov_interno'
        CROSS JOIN sec
        WHERE (m.created_at AT TIME ZONE 'America/Argentina/Buenos_Aires')::date
              = (NOW() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date
        GROUP BY sm.product_id
      )
      SELECT p.id                    AS product_id,
             p.official_name         AS nombre,
             COALESCE(p.condition, 'Sin categoría') AS condition,
             p.sub_condition,
             p.base_unit             AS unidad,
             pr.es_insumo, pr.es_produce,
             s.quantity              AS cantidad,
             s.quantity_units        AS unidades,
             s.min_stock,
             s.last_updated          AS actualizado,
             sc.last_updated         AS ultimo_conteo,
             h.retirado, h.devuelto, h.producido
      FROM prods pr
      JOIN core.products p ON p.id = pr.product_id
      CROSS JOIN sec
      LEFT JOIN operations.stock       s  ON s.sector_id  = sec.deposito AND s.product_id  = p.id
      LEFT JOIN operations.stock_count sc ON sc.sector_id = sec.deposito AND sc.product_id = p.id
      LEFT JOIN hoy h ON h.product_id = p.id
      WHERE COALESCE(p.is_active, TRUE)
      ORDER BY p.condition NULLS LAST, p.sub_condition NULLS LAST, p.official_name
    `

    const num = v => (v === null || v === undefined ? null : Number(v))
    return NextResponse.json(filas.map(f => ({
      product_id:    f.product_id,
      nombre:        f.nombre,
      condition:     f.condition,
      sub_condition: f.sub_condition,
      unidad:        f.unidad,
      es_insumo:     !!f.es_insumo,
      es_produce:    !!f.es_produce,
      cantidad:      num(f.cantidad),
      unidades:      num(f.unidades),
      min_stock:     num(f.min_stock),
      actualizado:   f.actualizado,
      ultimo_conteo: f.ultimo_conteo,
      retirado_hoy:  num(f.retirado)  ?? 0,
      devuelto_hoy:  num(f.devuelto)  ?? 0,
      producido_hoy: num(f.producido) ?? 0,
    })))
  } catch (error) {
    console.error('Error GET /api/cocina/stock:', error)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}
