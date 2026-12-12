# Proveedores — HU-26

El modelo conserva la razón social, el RUC, el estado y las fechas de creación y actualización. `createdAt` y `updatedAt` son marcas de tiempo; no guardan valores anteriores ni forman un historial completo de modificaciones. No se implementa versionado ni auditoría porque la historia no define ese requisito.

La desactivación usa `PurchaseOrdersService.hasPendingOrders(supplierId)` dentro de una transacción `ReadCommitted`. El proveedor se bloquea con `FOR NO KEY UPDATE`, se rechazan las órdenes `PENDING` y `PARTIALLY_RECEIVED` y solo entonces se cambia `isActive`. Las órdenes `RECEIVED` no bloquean la desactivación y el proveedor y sus órdenes se conservan.

La creación de órdenes adquiere el mismo bloqueo del proveedor y vuelve a comprobar `isActive` dentro de su transacción antes de insertar la orden. Así, la creación y la desactivación se serializan para un mismo proveedor sin bloquear a otros proveedores. Las recepciones HU-28 mantienen su flujo transaccional existente.

## Integración con órdenes de compra (HU-27)

`PurchaseOrdersService.hasPendingOrders(supplierId)` (módulo `purchase-orders`, exportado por `PurchaseOrdersModule`) considera pendientes tanto las órdenes `PENDING` como `PARTIALLY_RECEIVED`. El endpoint `PATCH /api/v1/suppliers/:id/deactivate` conserva JWT, UUID y permiso `suppliers:deactivate`; responde `409` cuando el proveedor ya está inactivo o mantiene órdenes pendientes.
