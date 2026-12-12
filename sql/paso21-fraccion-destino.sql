-- ============================================================
-- PASO 21 — En qué producto se fracciona cada producto
--
-- Cadena (casi todo lo que produce Cocina, salvo los rellenos de empanada):
--   COCINA 4 QUESOS (bulk, kg) ──Fraccionado──> FRACC. SALSA 4 QUESOS 2KG (bolsa)
--   FRACC. SALSA 4 QUESOS 2KG  ──Sucursal────>  POTE SALSA 4 QUESOS (500 g, venta Tango)
--
--   * fraction_target_product_id → producto en el que se fracciona (uno solo por producto)
--   * fraction_weight_kg (ya existía) → kg del producto que lleva CADA unidad del destino
--       4 QUESOS:                   destino FRACC. SALSA 4 QUESOS 2KG, 2 kg
--       FRACC. SALSA 4 QUESOS 2KG:  destino POTE SALSA 4 QUESOS,       0,5 kg
--
-- Se puede correr más de una vez. Si algo falla, no queda nada a medias.
-- ============================================================
BEGIN;

ALTER TABLE core.products
    ADD COLUMN IF NOT EXISTS fraction_target_product_id UUID;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_fraction_target_fk') THEN
        ALTER TABLE core.products
            ADD CONSTRAINT products_fraction_target_fk
            FOREIGN KEY (fraction_target_product_id) REFERENCES core.products(id) ON DELETE SET NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_fraction_target_not_self') THEN
        ALTER TABLE core.products
            ADD CONSTRAINT products_fraction_target_not_self
            CHECK (fraction_target_product_id IS NULL OR fraction_target_product_id <> id);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_products_fraction_target ON core.products(fraction_target_product_id);

COMMENT ON COLUMN core.products.fraction_target_product_id IS
    'Producto en el que se fracciona este (ej. 4 QUESOS → FRACC. SALSA 4 QUESOS 2KG). Los kg por unidad están en fraction_weight_kg';

COMMIT;

SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'core' AND table_name = 'products' AND column_name = 'fraction_target_product_id';
