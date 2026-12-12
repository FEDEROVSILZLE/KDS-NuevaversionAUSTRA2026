-- ============================================================
-- PASO 20 — Bulk para Fraccionado (revisado 12/12/2026)
--
-- Relevado en la base real: core.products YA TIENE
--   * fraction_weight_kg   → peso de una porción al fraccionar (se edita en Admin → Catálogo)
--   * shelf_life_days      → días de vida; es la "duración del bulk" (pendiente de cargar)
--   * max_tray_weight_kg   → peso máximo por bandeja
--   * must_use_same_day
--
-- La primera versión de este paso intentaba crear fraction_weight_kg (ya existía) y una
-- columna nueva bulk_shelf_life_days. El CHECK (> 0) falló con datos existentes, la
-- transacción se deshizo y bulk_shelf_life_days nunca se creó, pero quedó en
-- schema.prisma: por eso Prisma tiraba "The column `existe` does not exist" (el mensaje
-- de Postgres en castellano mal leído) al aplicar cambios del catálogo y al fraccionar.
-- Se sacó bulk_shelf_life_days del schema: la duración se maneja con shelf_life_days.
--
-- Este script ya no cambia nada: solo verifica.
-- ============================================================
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'core' AND table_name = 'products'
  AND column_name IN ('fraction_weight_kg', 'shelf_life_days', 'max_tray_weight_kg', 'must_use_same_day')
ORDER BY column_name;

-- Productos con porción cargada y bulk abierto
SELECT p.official_name, p.fraction_weight_kg, p.shelf_life_days, count(l.id) AS lotes_bulk_abiertos
FROM core.products p
LEFT JOIN operations.stock_lots l
       ON l.product_id = p.id AND l.is_bulk_remainder AND NOT l.is_consumed
WHERE p.fraction_weight_kg IS NOT NULL OR l.id IS NOT NULL
GROUP BY 1, 2, 3
ORDER BY 1;
