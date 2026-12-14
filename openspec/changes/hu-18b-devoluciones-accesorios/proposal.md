# HU-18b — Devoluciones de accesorios, parte 2

## Why

HU-18a guarda devoluciones de una venta confirmada, pero no actualiza el inventario según el estado recibido ni genera el movimiento requerido por RF-11/RF-16. Esta parte completa HU-18 original usando las entidades del diagrama de Tienda de Productos.

## What changes

- Rechazar en backend devoluciones cuyo producto no pertenezca a la categoría Accesorios.
- Si el producto devuelto está apto para venta, incrementar `Batch.availableQuantity`; si no está apto, conservar el saldo disponible.
- En la misma transacción, registrar en `InventoryMovement` tipo `DEVOLUCION_VENTA` el lote, cantidad, saldos anterior/resultante, motivo, fecha y usuario de sesión.
- Exponer los datos del movimiento en el historial existente.
- Mantener el registro de `ProductReturn` y su vínculo con `SaleDetail`; no crear tablas o clases nuevas.

## Scope and dependencies

- Actor: Bodeguero autenticado con `inventory:register-sale-return`.
- Requisitos: RF-11 y RF-16.
- Depende de HU-18a y de las entidades `ProductReturn`, `Batch` e `InventoryMovement` existentes.
- No incluye HU-24; su integración de sesión/roles se implementará en una rama independiente.

## Success criteria

- Devolución apta suma sus unidades al lote; devolución no apta no aumenta disponibilidad.
- Ambas condiciones crean un movimiento con saldos correctos y actor autenticado.
- Categorías distintas de Accesorios se rechazan sin mutar devolución, lote ni movimiento.
- El historial existente muestra el movimiento y sus datos requeridos.
- Casos cubiertos por pruebas de servicio/API y UI donde corresponda.

## Non-goals

- Cambiar la estructura UML o agregar modelos/tablas.
- Modificar los límites de devolución por línea implementados en HU-18a.
- Integrar o reemplazar el proveedor de autenticación del sistema (HU-24).
