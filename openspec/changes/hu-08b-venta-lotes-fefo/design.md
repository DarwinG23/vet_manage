## Context

La [propuesta de HU-08b](proposal.md) completa el registro existente para el Cajero. El servicio de ventas ordena lotes por vencimiento, pero selecciona uno solo que cubra el pedido, no excluye caducados y registra el saldo global del producto en los movimientos de venta. La pantalla tambien usa ese stock global para validar el carrito.

El [diagrama de Tienda de Productos](../../../docs/modulo-3-tienda-productos/diagramas/clases.md) y el [modelo Prisma](../../../vet-manage-api/prisma/schema/inventory.prisma) permiten reutilizar `Sale`, `SaleDetail`, `Batch` e `InventoryMovement`: una venta tiene varios detalles, cada detalle identifica un lote y cada movimiento afecta a un lote. Las devoluciones identifican el detalle vendido y su lote.

## Goals / Non-Goals

**Goals:**

- Escenario 4: vender primero del lote vigente que vence antes. Un pedido de 8 con lotes de 5 y 10 unidades deja saldos de 0 y 7 y conserva ambos descuentos en el historial.
- Escenario 5: excluir lotes vencidos del stock vendible. Un pedido de 4 con 3 unidades vencidas y 2 vigentes se rechaza informando que solo hay 2 disponibles, sin venta ni cambios de inventario.
- Conservar totales, precio cobrado, validacion de cantidades enteras positivas, fecha, cajero, permisos existentes y trazabilidad de las devoluciones.

**Non-Goals:** rehacer el flujo de ventas, seleccionar lotes manualmente, cambiar la politica de devoluciones o ajustar automaticamente el stock fisico al vencer un lote.

## Decisions

1. **Distinguir stock vendible y fisico.** El backend calcula `sellableStock` como la suma de las cantidades positivas de los lotes con fecha de vencimiento igual o posterior al dia UTC actual. Se usa la misma regla para la consulta y para confirmar; un lote que vence hoy sigue vigente, igual que en inventario. Agregar el campo a la consulta de productos sin cambiar `stock`. La pantalla de ventas usa el nuevo campo para mostrar disponibilidad y validar el carrito, y lo recarga tras confirmar o recibir un error de stock o concurrencia. No filtrar en el navegador ni redefinir el stock que usa el catalogo general.
2. **Asignar y descontar de forma atomica.** Mantener una linea de entrada por producto en `POST /inventory/sales`. En cada intento de la transaccion, tomar un unico dia UTC y procesar los productos en orden estable por ID. Si la suma de lotes vigentes no cubre el pedido, devolver el error de stock insuficiente con el nombre del producto y esa suma. Si alcanza, consumir por `expirationDate`, `createdAt` e `id` ascendentes, tomando de cada lote el minimo entre su saldo y la cantidad pendiente. Condicionar cada descuento al saldo observado y a la vigencia, y descontar el total pedido del stock fisico una sola vez por producto activo. Si el saldo fisico no respalda la operacion aunque los lotes si, cancelar sin cambios y distinguir esa inconsistencia de la falta de stock vendible.
3. **Reintentar la venta completa ante concurrencia.** Usar una transaccion Prisma `Serializable`; ante conflicto de escritura (`P2034`) o una actualizacion condicional que detecte datos obsoletos, rehacer la asignacion con lecturas nuevas, con un maximo de tres intentos en total. Si se agotan, devolver un conflicto recuperable. No saltar un lote anterior que cambio ni reintentar errores de validacion. Un fallo revierte la venta, los detalles y todos los descuentos del carrito.
4. **Reutilizar el detalle de venta por lote y vincular el movimiento.** Guardar un `SaleDetail` y un movimiento `VENTA` por lote consumido. Mantener el precio unitario aplicado y calcular subtotales por cantidad asignada sin alterar el total. Usar el saldo devuelto por el descuento para el saldo posterior y sumar la cantidad vendida para obtener el anterior. Agregar una FK opcional y unica `InventoryMovement.saleDetailId` para consultar en `GET /inventory/sales` los saldos y el cajero de los movimientos vinculados. La pantalla muestra un renglon por detalle con su lote; los detalles antiguos siguen visibles y sus saldos por lote figuran como no disponibles. No crear una tabla de asignaciones ni inferir vinculos de ventas antiguas por fecha y lote. La devolucion sigue operando por el ID del detalle original y el lote asociado.

## Risks / Trade-offs

- [Disponibilidad desactualizada en el carrito] -> La confirmacion en el backend es la fuente de verdad; si falla, conservar el carrito y recargar la disponibilidad.
- [Ventas simultaneas o ajustes sobre los mismos lotes] -> Probar con PostgreSQL que no se descuenten unidades dos veces y que no queden ventas parciales, incluso cuando una segunda linea no tenga stock.
- [Historial y devoluciones con varios detalles del mismo producto] -> Probar la venta de 5 + 3, sus saldos y la devolucion independiente por detalle. Probar tambien que un lote vencido no se elija aunque pueda cubrir todo el pedido y que un lote que vence hoy siga disponible.

## Migration Plan

- Aplicar primero la migracion aditiva de Prisma con la FK nullable, sin backfill; desplegar despues API y luego frontend. El arranque de la API en Compose ya ejecuta `npx prisma migrate deploy` y `npx prisma generate`.
- Si es necesario revertir, volver a las versiones anteriores del frontend y la API sin eliminar la columna ni los movimientos registrados. Los detalles generados por lote siguen siendo legibles con el modelo anterior.
- Desarrollo local: usar la configuracion de `.env.example` y arrancar con `make up` o `docker compose up --build -d`. No se agregan variables ni servicios. Se mantienen `API_PORT=3080`, `FRONTEND_PORT=5174`, `POSTGRES_PORT=55432` y `VITE_API_URL=http://localhost:3080/api/v1`; `DATABASE_URL` en Docker sigue usando el servicio `postgres:55432`.

## Open Questions

Ninguna para el alcance actual.
