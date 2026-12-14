# HU-18b · Devoluciones de accesorios, parte 2

| Campo | Descripción |
| --- | --- |
| Historia de origen | HU-18 · Devoluciones de productos vendidos de la categoría Accesorios |
| Actor | Bodeguero con permiso para registrar devoluciones |
| Requerimientos vinculados | RF-11, RF-16 |
| Dependencia | HU-18a · Registro de devoluciones |
| Sprint y estimación | Sprint 4 · Continuación de HU-18 |

Esta división de planificación no crea una HU independiente en el backlog funcional: HU-18a y HU-18b completan la HU-18 original.

## Criterios de aceptación

### Escenario 3 · Devolver un producto no apto para venta

~~~gherkin
Dado que existe una devolución pendiente de un accesorio vendido y el producto se recibe dañado
Cuando el bodeguero registra la cantidad devuelta con estado «No apto para venta» y motivo «Producto dañado»
Entonces la devolución queda asociada a la línea de venta y su lote
Y las existencias disponibles del lote y del producto no aumentan
Y el historial registra tipo «Devolución de venta», cantidad, saldos anterior y resultante iguales, fecha, hora, usuario responsable y motivo.
~~~

### Escenario 4 · Rechazar la devolución de una categoría distinta

~~~gherkin
Dado que una venta confirmada contiene un producto de una categoría distinta de «Accesorios»
Cuando el bodeguero intenta registrar su devolución
Entonces el sistema muestra «Solo se permiten devoluciones de productos de la categoría Accesorios»
Y no registra la devolución ni un movimiento y conserva las existencias.
~~~

### Escenario 10 · Consultar el movimiento de una devolución

~~~gherkin
Dado que se registró una devolución de accesorio
Cuando un usuario autorizado filtra el historial por «Devolución de venta»
Entonces el sistema muestra el producto, lote, cantidad, saldos anterior y resultante, fecha, hora, responsable y motivo.
~~~

## Reglas compartidas de HU-18

- Para «Apto para venta», el lote y el stock agregado del producto aumentan por la cantidad devuelta.
- Para «No apto para venta», el lote y el stock agregado permanecen iguales.
- La devolución, el ajuste de stock cuando aplica y el movimiento se guardan en una sola transacción.
- El movimiento reutiliza `InventoryMovement`; no se crea una clase o tabla nueva.

[Diseño e implementación](../../../openspec/changes/hu-18b-devoluciones-accesorios/design.md)
