## 1. Persistencia y disponibilidad

- [ ] 1.1 Agregar al esquema Prisma y a una migracion aditiva el vinculo opcional y unico `InventoryMovement.saleDetailId`. Verificar que la migracion aplica con movimientos existentes, sin modificar sus datos, y que el cliente Prisma se genera correctamente.
- [x] 1.2 Compartir entre la consulta de productos y la confirmacion de ventas el filtro de lotes con saldo positivo y vencimiento igual o posterior al dia UTC actual. Cubrir con pruebas la fecha anterior, la fecha actual y los lotes sin saldo.
- [x] 1.3 Exponer `sellableStock` como la suma de saldos de lotes elegibles en la consulta de productos. Probar que un producto con 3 unidades vencidas y 2 vigentes devuelve `sellableStock: 2` y conserva `stock: 5`.

## 2. Confirmacion e historial

- [x] 2.1 Sustituir la seleccion de un solo lote por la asignacion FEFO, con desempate por fecha de creacion e ID. Mantener una linea de entrada por producto y validar la suma vendible antes de asignar; probar el orden y el mensaje con la cantidad vigente cuando no alcanza.
- [x] 2.2 Aplicar descuentos condicionales por lote y descontar el total del stock fisico una sola vez por producto activo. Guardar en la misma transaccion la venta, un detalle y un movimiento `VENTA` vinculado por lote, con cajero y saldos anterior y posterior reales. Verificar que el precio aplicado y la suma de los subtotales se conserven y que un saldo fisico inconsistente cancele la operacion sin escrituras parciales.
- [x] 2.3 Usar una transaccion `Serializable` y reintentar la venta completa con lecturas nuevas ante un conflicto `P2034` o datos obsoletos, con un maximo de tres intentos en total. Probar que no se reintentan errores de validacion y que, si persiste el conflicto, se devuelve un error recuperable.
- [x] 2.4 Exponer en las respuestas de ventas los saldos por lote y el cajero a partir de los movimientos vinculados. Probar que las ventas anteriores siguen siendo visibles y que no se usan saldos globales como saldos historicos del lote.

## 3. Interfaz de ventas

- [x] 3.1 Usar `sellableStock` en la disponibilidad y las validaciones del carrito, sin cambiar el stock del catalogo general. Verificar que se recarga la disponibilidad tras confirmar o recibir un error de stock o concurrencia, y que se conserva el carrito si falla la venta.
- [x] 3.2 Mostrar en el historial una fila por detalle vendido con su lote, cantidad, precio aplicado y saldos; mostrar fecha, hora y cajero de la venta. Verificar que el historial distingue dos lotes del mismo producto y muestra como no disponibles los saldos anteriores al cambio.

## 4. Pruebas de aceptacion y regresion

- [ ] 4.1 Probar con PostgreSQL el escenario 4: vender 8 unidades desde dos lotes vigentes con saldos 5 y 10, verificar el reparto 5 + 3, los saldos 0 y 7, el descuento global de 8 y los dos movimientos vinculados. Confirmar que el historial conserva el precio aun si cambia el catalogo.
- [ ] 4.2 Probar con PostgreSQL el escenario 5: al pedir 4 unidades con 3 vencidas y 2 vigentes, se informan 2 disponibles y no se guardan cambios. Verificar tambien que un lote caducado queda intacto aunque cubra un pedido completo y que uno que vence hoy sigue disponible.
- [ ] 4.3 Probar con PostgreSQL que una segunda linea sin stock revierte todo el carrito y que dos ventas simultaneas o una venta concurrente con un ajuste no crean saldos negativos ni movimientos parciales.
- [ ] 4.4 Probar la devolucion por detalle en una venta con dos lotes del mismo producto: cada devolucion referencia el lote elegido y respeta el limite del detalle, sin cambiar la politica vigente.
- [ ] 4.5 Ejecutar las pruebas del backend y la compilacion de API y frontend. Comprobar en la pantalla de ventas los escenarios 4 y 5 y que el flujo existente de cantidades enteras positivas, subtotales, total y permisos sigue funcionando.
