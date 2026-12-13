## Why

El registro de ventas de RF-07 ya existe, pero hoy elige un solo lote que cubra toda la cantidad y puede usar lotes caducados. HU-08b completa ese flujo para que el cajero pueda vender el stock vigente en orden de vencimiento y consultar el descuento por lote.

## What Changes

- Completar los [escenarios 4 y 5 de la HU-08a](../../../docs/modulo-3-tienda-productos/historias-usuario/08-registrar-venta.md#escenario-4-se-vende-primero-el-lote-que-vence-antes), vinculada a RF-07 en Tienda de Productos. El actor es el Cajero; se parte de [`rf-07-sales-registration`](../rf-07-sales-registration/proposal.md) y de las dependencias HU-01, HU-02 y HU-03 de la historia.
- Asignar en forma automatica solo lotes vigentes con existencias, empezando por el que vence antes (FEFO) y pasando al siguiente cuando se agote. Para una venta de 8 con lotes de 5 y 10 unidades en ese orden, descontar 5 y 3 respectivamente, y dejar saldos de 0 y 7.
- Excluir lotes caducados del stock vendible mostrado al cajero y de la validacion al confirmar. Si se piden 4 unidades y hay 3 vencidas y 2 vigentes, rechazar toda la venta, informar que solo hay 2 unidades disponibles del producto y no modificar las existencias.
- Registrar en el historial cada lote utilizado, la cantidad descontada y sus existencias antes y despues. Confirmar la venta y todos sus descuentos como una sola operacion.
- Conservar el flujo de venta de uno o varios productos, sus subtotales y total, la validacion de cantidades enteras positivas, el registro de fecha y cajero y el precio historico. No se rehace el registro base ni se cambia la politica de devoluciones.

## Capabilities

### New Capabilities

- `sales-lot-allocation`: Asignacion FEFO de lotes vigentes, validacion del stock vendible y trazabilidad de existencias por lote dentro del registro de ventas existente.

### Modified Capabilities

Ninguna. La especificacion `sales` del registro base existe en el cambio anterior, no como especificacion base en `openspec/specs/`.

## Impact

- Backend de ventas e inventario: calculo de stock vendible, confirmacion de ventas y persistencia de los descuentos y movimientos por lote.
- API y pantalla de ventas: disponibilidad, mensajes de stock insuficiente e historial de varios lotes por producto. Se conserva la entrada de producto y cantidad sin seleccion manual de lotes.
- Verificar que las devoluciones que referencian el detalle y lote vendidos sigan funcionando cuando una venta utilice varios lotes de un producto.
