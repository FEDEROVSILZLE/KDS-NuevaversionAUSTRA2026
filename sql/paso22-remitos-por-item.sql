-- ============================================================
-- PASO 22 — Remitos por ítem, OK de carga de Depósito y "No se envía"
--
-- Decidido con Fede (13/12/2026):
--   * A Remitos van solo las empanadas confirmadas por ARMADO y lo que confirma DEPÓSITO.
--     Lo que preparan FÁBRICA y FRACCIONADO lo controla Depósito al cargar ("Para cargar").
--   * Un remito por sucursal puede juntar ítems de varios pedidos (cada ítem se vincula
--     a su remito en shipment_items).
--   * "No se envía": el ítem queda CANCELLED con cantidad 0; no traba el pedido.
--   * El número de remito lo pone la base (REM-AAAA-NNNNN) si la app lo manda vacío.
--   * La sucursal acepta el remito cargando lo recibido; el trigger
--     sync_branch_stock_on_receipt suma eso al stock de la sucursal (sin cambios).
--
-- Se puede correr más de una vez. Si algo falla, no queda nada a medias.
-- ============================================================
BEGIN;

-- 1. Remito STANDARD: necesita sucursal (antes necesitaba UN pedido)
UPDATE operations.shipments sh
   SET branch_code = bo.branch_code
  FROM operations.branch_orders bo
 WHERE sh.branch_code IS NULL AND bo.id = sh.branch_order_id;

ALTER TABLE operations.shipments DROP CONSTRAINT IF EXISTS express_needs_branch;
ALTER TABLE operations.shipments DROP CONSTRAINT IF EXISTS shipment_needs_branch;
ALTER TABLE operations.shipments ADD CONSTRAINT shipment_needs_branch
    CHECK (branch_code IS NOT NULL);

-- 2. OK de carga (Depósito controla lo de Fábrica / Fraccionado; para lo propio de
--    Depósito y Armado se completa al confirmar)
ALTER TABLE operations.branch_order_items ADD COLUMN IF NOT EXISTS load_checked_at TIMESTAMPTZ;
ALTER TABLE operations.branch_order_items ADD COLUMN IF NOT EXISTS load_checked_by VARCHAR(100);
ALTER TABLE operations.branch_order_items ADD COLUMN IF NOT EXISTS load_quantity   NUMERIC(10,3);

COMMENT ON COLUMN operations.branch_order_items.load_checked_at IS 'OK de carga: cuándo se controló para el camión (habilita Remitos)';
COMMENT ON COLUMN operations.branch_order_items.load_checked_by IS 'OK de carga: quién lo controló';
COMMENT ON COLUMN operations.branch_order_items.load_quantity   IS 'OK de carga: cantidad que sale (puede ser mayor a la pedida)';

-- 2b. Lo que Armado / Depósito ya confirmaron antes de este paso: OK de carga automático
--     (si no, no aparecería en Remitos)
UPDATE operations.branch_order_items i
   SET load_checked_at = COALESCE(i.confirmed_at, NOW()),
       load_checked_by = COALESCE(i.confirmed_by, 'paso22'),
       load_quantity   = COALESCE(i.confirmed_quantity, i.requested_quantity)
  FROM core.sectors s
 WHERE s.id = i.assigned_sector_id
   AND s.code IN ('ARMADO', 'DEPOSITO')
   AND i.item_status = 'READY_FOR_PICKUP'
   AND i.load_checked_at IS NULL
   AND NOT EXISTS (SELECT 1 FROM operations.shipment_items si WHERE si.branch_order_item_id = i.id);

-- 3. Un ítem de pedido no puede salir en dos remitos
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM operations.shipment_items
        WHERE branch_order_item_id IS NOT NULL
        GROUP BY branch_order_item_id HAVING count(*) > 1
    ) THEN
        RAISE NOTICE 'Hay ítems que ya salieron en más de un remito: no se crea el índice único (revisar a mano)';
    ELSE
        CREATE UNIQUE INDEX IF NOT EXISTS ux_shipment_items_branch_item
            ON operations.shipment_items(branch_order_item_id)
            WHERE branch_order_item_id IS NOT NULL;
    END IF;
END $$;

-- 4. Estado del pedido calculado desde sus ítems (reemplaza la versión del paso 6)
--    CANCELLED ("No se envía") no cuenta; agrega DISPATCHED y CANCELLED.
CREATE OR REPLACE FUNCTION operations.update_branch_order_status()
RETURNS trigger LANGUAGE plpgsql AS $function$
DECLARE
    v_order_id      UUID := COALESCE(NEW.branch_order_id, OLD.branch_order_id);
    v_total         INTEGER;
    v_activos       INTEGER;
    v_all_delivered BOOLEAN;
    v_all_sent      BOOLEAN;
    v_all_ready     BOOLEAN;
    v_any_ready     BOOLEAN;
    v_new_status    operations.order_status;
BEGIN
    SELECT count(*),
           count(*) FILTER (WHERE item_status IS DISTINCT FROM 'CANCELLED'),
           BOOL_AND(item_status = 'DELIVERED')                                    FILTER (WHERE item_status IS DISTINCT FROM 'CANCELLED'),
           BOOL_AND(item_status IN ('DISPATCHED', 'DELIVERED'))                   FILTER (WHERE item_status IS DISTINCT FROM 'CANCELLED'),
           BOOL_AND(item_status IN ('READY_FOR_PICKUP', 'DISPATCHED', 'DELIVERED')) FILTER (WHERE item_status IS DISTINCT FROM 'CANCELLED'),
           BOOL_OR (item_status IN ('READY_FOR_PICKUP', 'DISPATCHED', 'DELIVERED')) FILTER (WHERE item_status IS DISTINCT FROM 'CANCELLED')
      INTO v_total, v_activos, v_all_delivered, v_all_sent, v_all_ready, v_any_ready
      FROM operations.branch_order_items
     WHERE branch_order_id = v_order_id;

    IF v_total = 0 THEN
        RETURN COALESCE(NEW, OLD);              -- pedido sin ítems: no se toca
    ELSIF v_activos = 0 THEN
        v_new_status := 'CANCELLED';            -- todo "No se envía"
    ELSIF v_all_delivered THEN
        v_new_status := 'DELIVERED';
    ELSIF v_all_sent THEN
        v_new_status := 'DISPATCHED';
    ELSIF v_all_ready THEN
        v_new_status := 'READY_FOR_PICKUP';
    ELSIF v_any_ready THEN
        v_new_status := 'CONFIRMED_PARTIAL';
    ELSE
        v_new_status := 'PENDING_CONFIRMATION';
    END IF;

    UPDATE operations.branch_orders
       SET status = v_new_status, updated_at = NOW()
     WHERE id = v_order_id AND status IS DISTINCT FROM v_new_status;

    RETURN COALESCE(NEW, OLD);
END;
$function$;

-- 5. Recalcular el estado de los pedidos que ya existen
UPDATE operations.branch_order_items i
   SET item_status = i.item_status
 WHERE i.id IN (SELECT DISTINCT ON (branch_order_id) id
                  FROM operations.branch_order_items
                 ORDER BY branch_order_id, id);

COMMIT;

-- Verificación
SELECT 'restricciones remitos' AS chequeo, string_agg(conname, ', ') AS resultado
  FROM pg_constraint WHERE conrelid = 'operations.shipments'::regclass AND contype = 'c'
UNION ALL
SELECT 'columnas OK de carga', string_agg(column_name, ', ')
  FROM information_schema.columns
 WHERE table_schema = 'operations' AND table_name = 'branch_order_items' AND column_name LIKE 'load_%'
UNION ALL
SELECT 'índice remito único por ítem', COALESCE((SELECT indexname FROM pg_indexes WHERE indexname = 'ux_shipment_items_branch_item'), 'NO CREADO (ver NOTICE)')
UNION ALL
SELECT 'pedidos por estado', string_agg(status || '=' || n, ', ')
  FROM (SELECT status::text, count(*) n FROM operations.branch_orders GROUP BY 1) x;
