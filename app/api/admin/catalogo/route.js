// app/api/admin/catalogo/route.js
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/app/api/auth/[...nextauth]/route'
import { canAccess } from '@/lib/access'
import { prisma } from '@/lib/prisma'
import { Prisma } from '@prisma/client'


// Convierte BigInt y Decimal a Number para que JSON.stringify no explote
function serialize(rows) {
  return JSON.parse(JSON.stringify(rows, (_, v) =>
    typeof v === 'bigint' ? Number(v) :
    (v && v.constructor && v.constructor.name === 'Decimal') ? Number(v) : v
  ))
}

// BAJO si está en o por debajo del mínimo, EXCESO si llega al máximo, OK si no.
// Sin stock contado → null (no se puede opinar).
function estadoStock(qty, minimo, maximo) {
  if (qty === null || qty === undefined) return null
  if (minimo != null && qty <= Number(minimo)) return 'BAJO'
  if (maximo != null && qty >= Number(maximo)) return 'EXCESO'
  return 'OK'
}

export async function GET(request) {
  const session = await getServerSession(authOptions)
  if (!session || !canAccess(session.user?.sector, 'ADMIN')) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

  const { searchParams } = new URL(request.url)
  const sectorId = searchParams.get('sector_id') ? parseInt(searchParams.get('sector_id')) : null
  const buscar   = searchParams.get('buscar')?.trim() || ''
  const alertas  = searchParams.get('alertas') === 'true'

  // Modo alertas: solo productos BAJO reorden, todos los sectores
  // Usa stock_detailed (vista SQL que ya calcula stock_status)
  // Valores reales de stock_status: 'BAJO' | 'EXCESO' | 'OK'
  // Nota: la vista filtra filas con quantity=0 y sin reorder_point, eso es correcto
  // para alertas (sin reorder_point configurado no hay alerta posible)
  if (alertas) {
    try {
      // Consulta directa a operations.stock: solo filas contadas (last_movement_type
      // no nulo) con un mínimo cargado y stock igual o por debajo de ese mínimo.
      const rows = await prisma.$queryRaw`
        SELECT
          st.product_id::text || '-' || st.sector_id::text AS id,
          st.product_id,
          p.official_name   AS nombre,
          p.condition,
          st.sector_id,
          sec.code          AS sector_code,
          sec.name          AS sector_name,
          st.quantity       AS stock_qty,
          st.unit           AS unidad,
          st.last_movement_type AS last_movement,
          st.min_stock,
          st.reorder_point,
          st.max_stock,
          'BAJO'            AS stock_status,
          st.last_updated
        FROM operations.stock st
        JOIN core.products p  ON p.id  = st.product_id AND p.is_active = true
        JOIN core.sectors  sec ON sec.id = st.sector_id
        WHERE st.reorder_point IS NOT NULL
          AND st.last_movement_type IS NOT NULL
          AND st.quantity <= st.reorder_point
        ORDER BY sec.name, p.official_name
      `
      return NextResponse.json(serialize(rows))
    } catch (err) {
      console.error('[GET /api/admin/catalogo alertas]', err.message)
      return NextResponse.json({ error: err.message }, { status: 500 })
    }
  }

  // Modo normal: productos del sector según supply_rules + su stock en ese sector
  // Si no hay sector elegido → lista vacía (no tiene sentido mostrar 585 sin contexto)
  if (!sectorId) {
    return NextResponse.json([])
  }

  try {
    // Partimos de supply_rules filtrado por supplier_sector_id = sectorId.
    // DISTINCT ON (p.id) por si un producto tiene varias reglas para el mismo sector.
    // LEFT JOIN a stock con sector_id = sectorId (mismo id, doble uso).
    const buscarClause = buscar
      ? Prisma.sql`AND p.official_name ILIKE ${'%' + buscar + '%'}`
      : Prisma.empty

    const rows = await prisma.$queryRaw`
      SELECT DISTINCT ON (p.official_name, p.id)
        p.id,
        p.official_name            AS nombre,
        p.base_unit                AS unidad,
        p.condition,
        p.sub_condition,
        p.codigo_tango,
        p.conversion_factor,
        p.fraction_weight_kg       AS porcion_kg,
        p.fraction_target_product_id AS destino_id,
        (SELECT t.official_name FROM core.products t WHERE t.id = p.fraction_target_product_id) AS destino_nombre,
        p.is_for_branches          AS para_sucursal,
        p.is_produced_in_kitchen   AS cocina,
        p.is_produced_in_fabrica   AS fabrica,
        p.is_produced_in_armado    AS armado,
        p.is_produced_in_fraccionado AS fraccionado,
        p.is_fractionable          AS fracionable,
        -- Fila creada solo para guardar límites (sin conteo todavía) → stock desconocido
        CASE WHEN st.last_movement_type IS NULL AND st.last_updated IS NULL
             THEN NULL ELSE st.quantity END AS stock_qty,
        st.quantity_units          AS stock_units,
        st.unit                    AS stock_unit,
        st.min_stock,
        st.reorder_point,
        st.max_stock,
        st.last_updated,
        st.last_movement_type      AS last_movement
      FROM core.supply_rules sr
      JOIN core.products p
        ON p.id = sr.product_id
       AND p.is_active = true
      LEFT JOIN operations.stock st
        ON st.product_id = p.id
       AND st.sector_id  = ${sectorId}
      WHERE sr.supplier_sector_id = ${sectorId}
        AND sr.is_active = true
        ${buscarClause}
      ORDER BY p.official_name ASC, p.id ASC
    `

    // Calcular semáforo en JS (igual que antes)
    const resultado = rows.map(r => {
      // stock_units viene ya calculado por operations.update_stock(); si por algún
      // motivo faltara (fila vieja) pero el producto tiene conversion_factor, se
      // deriva acá mismo a partir del peso total.
      const conversionFactor = r.conversion_factor ? Number(r.conversion_factor) : null
      const stockQty = r.stock_qty != null ? Number(r.stock_qty) : null
      const stockUnits = r.stock_units != null
        ? Number(r.stock_units)
        : (conversionFactor && stockQty != null ? stockQty / conversionFactor : null)

      return {
        ...r,
        codigo_tango:      r.codigo_tango  ? Number(r.codigo_tango)  : null,
        conversion_factor: conversionFactor,
        stock_qty:         stockQty,
        stock_units:       stockUnits != null ? Math.round(stockUnits) : null,
        min_stock:         r.min_stock != null ? Number(r.min_stock) : null,
        reorder_point:     r.reorder_point != null ? Number(r.reorder_point) : null,
        max_stock:         r.max_stock != null ? Number(r.max_stock) : null,
        porcion_kg:        r.porcion_kg != null ? Number(r.porcion_kg) : null,
        stock_status: estadoStock(stockQty, r.reorder_point, r.max_stock),
      }
    })

    return NextResponse.json(serialize(resultado))
  } catch (err) {
    console.error('[GET /api/admin/catalogo]', err.message)
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
