# HU-08a · Registrar venta

| Campo | Descripción |
| --- | --- |
| **Nombre** | Registrar venta |
| **Número** | HU-08a |
| **Actor** | Cajero |
| **Requerimientos vinculados** | RF-07 |
| **Módulo responsable** | Tienda de Productos |
| **Dependencias** | HU-01, HU-02, HU-03 |
| **Estimación** | 13 puntos |
| **Sprint planificado** | Sprint 2 |

**Historia**

> Como cajero, quiero registrar las ventas eligiendo los productos y la cantidad que lleva el cliente, para cobrar el total correcto y que las unidades disponibles se actualicen en el sistema.

## Criterios de aceptación

### Escenario 1: Venta registrada correctamente

```gherkin
Dado que el producto «Antiparasitario X» cuesta $10 y tiene 20 unidades disponibles
Cuando el cajero elige el producto, escribe 3 unidades y confirma la venta
Entonces el sistema muestra un total de $30 y guarda la venta
Y el producto queda con 17 unidades disponibles
Y la venta queda registrada en el historial con los productos vendidos, sus lotes, las cantidades, la fecha y hora, el cajero responsable y las existencias antes y después de la venta
```

### Escenario 2: Venta de varios productos

```gherkin
Dado que el cliente lleva 2 unidades de «Antiparasitario X» a $10 cada una y 1 unidad de «Shampoo Y» a $8
Cuando el cajero agrega ambos productos a la venta
Entonces el sistema muestra un subtotal de $20 para el antiparasitario, $8 para el shampoo y un total de $28
```

### Escenario 3: No hay suficientes unidades disponibles

```gherkin
Dado que el producto «Antiparasitario X» tiene solo 4 unidades disponibles
Cuando el cajero intenta vender 5 unidades
Entonces el sistema no permite la venta y muestra «Stock insuficiente: solo hay 4 unidades disponibles de Antiparasitario X»
Y las unidades disponibles no cambian
```

### Escenario 4: Se vende primero el lote que vence antes

```gherkin
Dado que el producto tiene un lote con 5 unidades que vence en diciembre y otro con 10 unidades que vence en marzo
Cuando el cajero vende 8 unidades
Entonces el sistema descuenta las 5 unidades del lote de diciembre y las 3 unidades restantes del lote de marzo
Y el lote de diciembre queda con 0 unidades y el de marzo con 7
Y el historial registra los datos de existencias por cada lote
```

### Escenario 5: Los lotes vencidos no se venden

```gherkin
Dado que el producto tiene un lote vencido con 3 unidades y otro lote vigente con 2 unidades
Cuando el cajero intenta vender 4 unidades
Entonces el sistema no permite la venta y muestra «Stock insuficiente: solo hay 2 unidades disponibles de Antiparasitario X»
```

### Escenario 6: Cantidad no válida

```gherkin
Dado que el cajero está registrando una venta
Cuando escribe una cantidad de 0, un número negativo o un número decimal como 2,5
Entonces el sistema no permite confirmar la venta
Y muestra que la cantidad debe ser un número entero mayor que cero
```

### Escenario 7: El precio de la venta no cambia después

```gherkin
Dado que se vendió «Antiparasitario X» a $10
Cuando al día siguiente el precio del producto cambia a $12
Entonces la venta anterior sigue mostrando el precio de $10
```