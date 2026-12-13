## ADDED Requirements

### Requirement: Asignar lotes vigentes por orden de vencimiento

El sistema SHALL asignar automaticamente la cantidad solicitada a lotes del producto con saldo positivo y fecha de vencimiento igual o posterior al dia calendario UTC actual. SHALL consumir primero el lote que vence antes y pasar al siguiente solo cuando se agote o dejar de asignar cuando se cubra el pedido. Para vencimientos iguales, SHALL ordenar por fecha de creacion y luego por identificador del lote.

#### Scenario: Escenario 4 - Repartir una venta entre lotes vigentes
- **GIVEN** un producto tiene un lote vigente de 5 unidades que vence antes y otro lote vigente de 10 unidades que vence despues
- **WHEN** el cajero confirma una venta de 8 unidades
- **THEN** el sistema descuenta 5 del primer lote y 3 del segundo, deja sus saldos en 0 y 7 respectivamente y reduce el stock fisico del producto en 8 unidades en total.

#### Scenario: No usar un lote vencido aunque cubra todo el pedido
- **GIVEN** hay un lote vencido con 10 unidades y dos lotes vigentes con 2 unidades cada uno
- **WHEN** el cajero confirma una venta de 3 unidades
- **THEN** el sistema toma 2 del lote vigente que vence antes y 1 del siguiente, y el lote vencido conserva sus 10 unidades.

#### Scenario: Un lote que vence hoy sigue disponible
- **GIVEN** un lote con saldo positivo vence en la fecha UTC actual y otro lote con saldo positivo vence despues
- **WHEN** el cajero confirma un pedido que el primer lote puede cubrir
- **THEN** el sistema asigna el pedido completo al lote que vence hoy y no descuenta del siguiente.

### Requirement: Mostrar y validar el stock vendible

El sistema SHALL mostrar en ventas la suma de las existencias de los lotes vigentes, sin redefinir el stock fisico del inventario. Al confirmar, el servidor SHALL validar de nuevo el stock vendible y rechazar la venta completa si no alcanza para algun producto, indicando el producto y su cantidad disponible.

#### Scenario: Escenario 5 - Rechazar un pedido que solo se cubriria con lotes vencidos
- **GIVEN** Antiparasitario X tiene 3 unidades vencidas y 2 vigentes
- **WHEN** se intenta confirmar un pedido de 4 unidades
- **THEN** el sistema informa `Stock insuficiente: solo hay 2 unidades disponibles de Antiparasitario X`, no registra la venta ni altera las existencias.

#### Scenario: Mostrar disponibilidad distinta del stock fisico
- **GIVEN** un producto tiene 5 unidades fisicas, de las cuales 3 estan vencidas
- **WHEN** el cajero consulta el producto para armar una venta
- **THEN** la pantalla de ventas muestra 2 unidades disponibles, mientras el catalogo de inventario conserva el stock fisico de 5.

### Requirement: Confirmar la venta y los descuentos como una sola operacion

El sistema SHALL guardar la venta, sus detalles, los descuentos y los movimientos de inventario en una sola operacion. Si hay un cambio concurrente, SHALL confirmar solo una asignacion que siga siendo valida o rechazar el pedido sin guardar cambios parciales.

#### Scenario: Fallar una linea revierte toda la venta
- **GIVEN** una venta incluye un producto con stock vigente suficiente y otro sin stock vigente suficiente
- **WHEN** el cajero confirma el carrito
- **THEN** no se crea ninguna venta, detalle ni movimiento y los saldos de ambos productos y sus lotes permanecen intactos.

#### Scenario: Dos ventas compiten por las mismas unidades vigentes
- **GIVEN** un producto dispone de 5 unidades vigentes en total y no hay otras entradas ni salidas
- **WHEN** dos cajeros intentan confirmar al mismo tiempo ventas de 4 unidades cada una
- **THEN** como maximo se confirma una venta, nunca se descuentan mas de 5 unidades y la venta rechazada no deja descuentos ni movimientos parciales.

### Requirement: Conservar la trazabilidad y el precio por lote vendido

Para cada lote consumido en una venta nueva, el sistema SHALL conservar el detalle vendido y su movimiento, con la cantidad descontada, el saldo anterior y posterior del lote y el cajero responsable. El historial SHALL identificar la venta, su fecha y hora, el producto y cada lote utilizado con sus saldos y el precio aplicado. Repartir una venta entre lotes no SHALL cambiar el importe cobrado ni la referencia de las devoluciones al detalle y lote originales.

#### Scenario: Consultar el historial de una venta repartida
- **GIVEN** una venta descuento 5 unidades de un lote con saldo inicial de 5 y 3 unidades de otro con saldo inicial de 10, a $10 por unidad
- **WHEN** se consulta el historial despues de que cambia el precio del catalogo
- **THEN** aparecen ambos lotes con sus cantidades y saldos de 5 a 0 y de 10 a 7, el cajero y la fecha y hora de la venta, y se conservan el precio aplicado de $10 y el total de $80.

#### Scenario: Consultar una venta previa al registro de saldos por lote
- **GIVEN** una venta anterior no tiene un movimiento vinculado a su detalle
- **WHEN** se consulta su historial
- **THEN** el detalle sigue visible y se indican los saldos por lote como no disponibles, sin mostrar el saldo del producto como si fuera el del lote.

#### Scenario: Devolver unidades de uno de los lotes vendidos
- **GIVEN** una venta contiene dos detalles del mismo producto procedentes de lotes distintos y el producto cumple las condiciones existentes para una devolucion
- **WHEN** se registra una devolucion sobre uno de esos detalles
- **THEN** la devolucion referencia el detalle y lote elegidos y su cantidad se valida solo contra lo vendido y lo ya devuelto para ese detalle.
