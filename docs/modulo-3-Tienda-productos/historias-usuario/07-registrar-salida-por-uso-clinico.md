# HU-07 – Registrar salida por uso clínico

## Información general

| Campo | Información |
|---|---|
| Nombre | Registrar salida por uso clínico |
| Número | HU-07 |
| Actor | Veterinario |
| Requerimientos vinculados | RF-08 |
| Módulo responsable | Tienda de Productos |
| Dependencias | HU-02 |
| Estimación | 5 puntos |
| Sprint planificado | Sprint 2 |

## Descripción

Como veterinario, quiero registrar el producto, lote y cantidad utilizados durante una consulta, para actualizar las existencias del inventario y conservar el historial de los productos consumidos.

## Criterios de aceptación (Gherkin)

**Escenario 1: Registrar correctamente una salida por uso clínico**

- Dado que el veterinario ha iniciado sesión, tiene permisos para registrar salidas clínicas, existe una consulta registrada y los lotes «L-ANT-001» y «L-ANT-002» del producto «Antiparasitario X» tienen 20 unidades disponibles que no han sido descontadas previamente
- Cuando selecciona la consulta, el producto «Antiparasitario X», ingresa una cantidad de 3 unidades y confirma la operación
- Entonces el sistema identifica automáticamente los lotes disponibles y descuenta las 3 unidades utilizadas solamente del lote «L-ANT-001», sin modificar las unidades del «L-ANT-002», y registra el movimiento asociado a la consulta, indicando el producto, lote, cantidad, fecha, hora, nombre del usuario responsable, tipo de movimiento, existencias anteriores y existencias resultantes.

**Escenario 2: Impedir una salida por existencias insuficientes**

- Dado que el veterinario ha iniciado sesión, tiene permisos para registrar salidas clínicas, está registrando productos utilizados durante una consulta y el lote «L-ANT-001» tiene únicamente 2 unidades disponibles del producto «Antiparasitario X»
- Cuando selecciona la consulta, el producto «Antiparasitario X», ingresa una cantidad de 3 unidades y confirma la operación
- Entonces el sistema rechaza la operación, presenta el mensaje «Unidades de producto insuficiente» (indicando la cantidad actual en stock (2)) y conserva las 2 unidades disponibles sin registrar el movimiento.

**Escenario 3: Impedir el registro de cantidades inválidas**

- Dado que el veterinario ha iniciado sesión, tiene permisos para registrar salidas y ha seleccionado una consulta existente y un producto «Antiparasitario X» cuyo lote «L-ANT-001» tiene únicamente 2 unidades disponibles
- Cuando ingresa una cantidad de cero, negativa o decimal y confirma la operación
- Entonces el sistema rechaza la salida, indica que la cantidad utilizada debe ser un número entero mayor que cero y no modifica las existencias ni registra el movimiento.

## Implementación

**Modelo de datos** (`prisma/schema/inventory.prisma`, migración `20261208180000_link_clinical_use_to_appointments`)

`InventoryMovement` agrega `appointmentId`, una referencia opcional a `Cita`. El movimiento usa el tipo `USO_CLINICO`, que ya existía.

**API** (módulo `inventory`)

| Método y ruta | Permiso | Descripción |
|---|---|---|
| `GET /api/v1/inventory/clinical-uses/consultations` | `inventory:register-clinical-use` | Lista las consultas que se pueden seleccionar |
| `POST /api/v1/inventory/clinical-uses` | `inventory:register-clinical-use` | Registra la salida con `{ appointmentId, productId, quantity }` |

El permiso nuevo se asigna al Veterinario. No se reutiliza `inventory:register-exit` porque es el permiso de ventas del Cajero.

**Frontend:** `Inventario › Salida por uso clínico` (`/inventory/clinical-uses/new`). El movimiento también aparece en el detalle del lote y en el historial de movimientos del Gerente.

## Decisiones

La historia no define estos puntos:

- **Consulta:** es una cita de tipo `CONSULTA` que no esté cancelada ni marcada como inasistencia. La atención clínica (HU-30 del Módulo 1) todavía no está implementada. No se restringe al veterinario asignado a la cita.
- **Lote:** se descuenta de un solo lote, el que caduca primero entre los que cubren toda la cantidad, como en ventas (HU-08). Si ninguno la cubre, se rechaza.
  Si el total alcanza pero ningún lote por sí solo, el mensaje lo explica e indica las unidades del lote que caduca primero.
- **Lotes caducados:** no se utilizan ni se cuentan como disponibles.

## Resultados de los escenarios de aceptación

Ejecutados el 2026-12-08 contra la API en Docker Compose con `veterinario@vetmanage.local`.

| Escenario | Resultado |
|---|---|
| 1. Registrar una salida | ✅ `201`: «L-ANT-001» pasó de 20 a 17, «L-ANT-002» siguió en 20 y el movimiento quedó asociado a la consulta N.º 3. |
| 2. Existencias insuficientes | ✅ `409` «Unidades de producto insuficiente. Cantidad actual en stock: 2»; se conservaron las 2 unidades. |
| 3. Cantidades inválidas | ✅ `0`, `-1`, `2.5` y `abc` → `400` «La cantidad utilizada debe ser un número entero mayor que cero»; sin cambios. |

Control de acceso: Cajero y Bodeguero `403`; sin sesión `401`.

## Defectos corregidos (Sprint 3)

| Defecto | Caso | Corrección |
|---|---|---|
| DEF-011 | CP-177 | La ventana de confirmación se titula «Confirmar salida por uso clínico», indica el lote que se usará y escribe «1 unidad» en singular. |
| DEF-012 | CP-179 | Al elegir el producto se consultan sus lotes; si no hay existencias suficientes se avisa antes de pedir la confirmación. |
| DEF-013 | CP-187 | Si el total alcanza pero ningún lote, el mensaje explica que se usa un único lote y muestra las unidades del que caduca primero. Ejemplo: «… el lote L-ANT-001, que caduca primero, tiene 14 unidades disponibles (existencias totales: 34).» |
| DEF-014 | CP-178 | El detalle del lote muestra la caducidad y la fecha de los movimientos en día/mes/año con hora de 24 horas (por ejemplo, 23/10/2027 y 09/12/2026 12:12). |
