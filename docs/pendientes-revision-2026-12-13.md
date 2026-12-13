# Pendientes — revisión general de austra-kds

Revisión de código del 13/12/2026 sobre master `b5ce20b` (páginas, APIs, lib, middleware y schema).
Marcar con `[x]` a medida que se resuelven. "Verificar" = depende de la base, hay que consultarla antes de corregir.

## A. Críticos — pueden perder o duplicar mercadería

- [x] **A1. El remito marca todo el pedido como despachado** — *resuelto 13/12 (paso 22): remitos por ítem; solo Armado + OK de carga de Depósito; "No se envía"; el estado del pedido lo calcula el trigger* — `app/api/remitos/pedidos/route.js` (POST)
  Pone `branch_orders.status = DISPATCHED`. Si Depósito ya pickeó y Armado confirma después ítems del mismo pedido, no vuelven a aparecer en Remitos.
  **Decidido (13/12):** Remitos trabaja por ítem, como la app vieja (empanadas confirmadas + pedidos confirmados salida): muestra solo lo confirmado por **Armado (empanadas)** y **Depósito**, que todavía no salió en un remito, agrupado por sucursal. El pedido pasa a despachado cuando salieron todos sus ítems.
  **Abierto:** qué pasa con ítems que no se pueden mandar (sin stock): hace falta "no se envía / faltante" para que el pedido se cierre. Triggers en la base: `update_order_status_after_item_change`, `generate_shipment_number_before_insert`, `sync_branch_stock_on_receipt` (pedir su código).
- [x] **A2. Varios pedidos de una sucursal quedan bajo uno solo** — *resuelto 13/12 (paso 22): un remito por sucursal junta varios pedidos; la sucursal lo recibe en "Remitos en tránsito" (bueno + dañado → stock)* — `app/api/remitos/pedidos/route.js` (GET/POST)
  La sucursal manda un pedido por categoría; Remitos agrupa por sucursal y usa el `order_id` del primer ítem. Los otros pedidos nunca pasan a despachado.
  **Decidido (13/12):** la sucursal no influye en el remito al pedir. Al generarse el remito le aparece "Remitos en tránsito"; lo acepta (con recibido / dañado) y suma al stock de su depósito. Va con el paso 19.
- [ ] **A3. La impresión del remito puede fallar después de generarlo** — *mitigado 13/12: lista "Emitidos este día" con reimprimir; plantilla preimpresa pendiente* — `app/remitos/page.jsx` (`generarRemito` → `imprimirRemito`)
  `window.open` después del `await` → el navegador puede bloquearlo; se muestra "Error al generar remito" aunque el remito ya quedó creado y los ítems despachados.
  **Postergado (13/12):** se trabaja junto con la plantilla preimpresa de la impresora.
- [x] **A4. Una pantalla vieja puede pisar estados** — *resuelto 13/12 (`lib/confirmarItems.js`)* — POST de `armado/pedidos`, `deposito/pedidos`, `fabrica/pedidos`, `fraccionado/pedidos`; PATCH de `fabrica/marcar`, `fraccionado/marcar`
  Actualizan por `id` sin mirar estado ni sector: un ítem ya DISPATCHED puede volver a READY/IN_PRODUCTION → doble remito.
  Ahora solo se toca un ítem del propio sector y todavía pendiente; los demás vuelven como "rechazados" y la pantalla avisa y recarga. Se puede confirmar **más** de lo pedido (cantidad ≥ 0).

## B. Importantes

- [ ] **B5. Cocina acumula los confirmados de todos los días** — `app/api/cocina/ordenes/route.js` (GET sin filtro de fecha).
- [ ] **B6. Horario de Fábrica invertido** — `app/api/fabrica/pedidos/route.js`
  Después de `visibility_start_hour` devuelve "fuera de horario"; el diseño original era ver *desde* esa hora. *Verificar* `core.sectors.config` de FABRICA.
- [ ] **B7. Número de pedido a Cocina** — `app/api/armado/cocina/route.js`
  `count + 1` del día choca si dos tablets envían juntas (`order_number` único → error 500); la fecha sale de UTC (después de las 21 h, la de mañana).
- [ ] **B8. Remito sin número real** — se guarda `REM-TEMP-<timestamp>` y el impreso no lleva número. Si es remito "R" formal, falta numeración correlativa.
- [ ] **B9. Retiros express no existen** — el modo retiro solo agrega la nota "RETIRO EXPRESS"; nadie crea `shipments` EXPRESS_PICKUP, la pestaña Retiros siempre está vacía. Además `api/remitos/retiros?fecha=` muestra el día anterior.
- [ ] **B10. "Estado en vivo" de Admin** — `app/api/admin/estado-live/route.js` depende de `operations.sector_workload`, `audit.get_recent_activity` y `operations.branch_orders_dashboard`. *Verificar* que existan (el Dashboard tenía el mismo problema).

## C. Menores

- [ ] **C11.** El conteo de stock acepta cantidades negativas — `app/api/stock/conteo/route.js`.
- [ ] **C12.** El pedido de sucursal no valida cantidad (0, negativa, texto) ni que el producto sea `is_for_branches` — `app/api/sucursales/pedidos/route.js`.
- [ ] **C13.** Producto con solo mínimo/máximo cargado (fila de stock en 0 sin conteo) contado en 0 no queda como contado; en el panel de Stock de Cocina se ve como 0.
- [ ] **C14.** Fechas por defecto en UTC (después de las 21 h toman mañana): pedido de sucursal sin `fechaEntrega` y estimación de Armado.
- [ ] **C15.** Armado → Pedir a Cocina separa EMP/FRACC solo por nombre; Cocina usa `lib/rellenos.js` (nombre o subcategoría).
- [ ] **C16.** Receta con `yield_quantity = 0` da cantidades infinitas — `app/api/cocina/receta/route.js`.
- [ ] **C17.** Sesión JWT de 30 días: desactivar un usuario no lo saca hasta que vence; login sin límite de intentos.
- [ ] **C18.** Quedan emojis en Depósito, Remitos, Stock, Sucursales y login (el login usa lucide-react).

## D. Ya conocidos — diseño en `paso19-stock-sucursales.md`

- [ ] **D1.** La planilla de Armado suma a Depósito (debería ser la cámara de Armado).
- [ ] **D2.** Los remitos no descuentan stock; falta el paso "camión cargado → confirmar artículos".
- [ ] **D3.** Fraccionado no mueve `operations.stock` (solo lotes).
- [ ] **D4.** El trigger de lotes no carga `tray_number` (no aparece el cuadrado rojo de bandeja).
- [ ] **D5.** Stock por sucursal + cruce con ventas de Tango (CSV, formato a definir).
- [ ] **D6.** Recetario de sucursal (fase 2).

## Orden sugerido

1. A3 y A4 — chicos, evitan errores de mercadería ya.
2. A1 y A2 — junto con D2 ("camión cargado").
3. Consultas a la base para A1, B6 y B10.
4. Resto de B, después C.
