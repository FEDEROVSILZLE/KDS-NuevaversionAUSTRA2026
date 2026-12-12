-- ============================================================
-- PASO 20 — Bulk para Fraccionado: columnas de producto
--
--   * fraction_weight_kg    → peso de cada porción al fraccionar (la pantalla "Bulk pendiente"
--                              la usa para calcular las porciones posibles). Faltaba en la base
--                              y por eso /api/fraccionado/bulk fallaba siempre.
--   * bulk_shelf_life_days  → duración del bulk en días. PENDIENTE de definir por producto;
--                              por ahora no la usa nada (el vencimiento lo sigue poniendo
--                              el trigger generate_lots_after_production_confirm).
--
-- Se puede correr más de una vez.
-- ============================================================
BEGIN;

ALTER TABLE core.products ADD COLUMN IF NOT EXISTS fraction_weight_kg   NUMERIC(10,3);
ALTER TABLE core.products ADD COLUMN IF NOT EXISTS bulk_shelf_life_days INTEGER;

ALTER TABLE core.products DROP CONSTRAINT IF EXISTS products_fraction_weight_kg_chk;
ALTER TABLE core.products ADD  CONSTRAINT products_fraction_weight_kg_chk
    CHECK (fraction_weight_kg IS NULL OR fraction_weight_kg > 0);

ALTER TABLE core.products DROP CONSTRAINT IF EXISTS products_bulk_shelf_life_days_chk;
ALTER TABLE core.products ADD  CONSTRAINT products_bulk_shelf_life_days_chk
    CHECK (bulk_shelf_life_days IS NULL OR bulk_shelf_life_days > 0);

COMMENT ON COLUMN core.products.fraction_weight_kg   IS 'Peso de una porción al fraccionar el bulk (en la unidad base del producto)';
COMMENT ON COLUMN core.products.bulk_shelf_life_days IS 'Días de vida del bulk desde que lo produce Cocina. PENDIENTE: todavía no se usa';

COMMIT;

SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'core' AND table_name = 'products'
  AND column_name IN ('fraction_weight_kg', 'bulk_shelf_life_days');
