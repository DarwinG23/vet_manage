# HU-14 · Generar reporte de lotes caducados

| Campo | Descripción |
| --- | --- |
| **Número** | HU-14 |
| **Actor** | Gerente |
| **Requerimientos vinculados** | RF-15 |
| **Módulo responsable** | Tienda de Productos |
| **Dependencias** | HU-12 · Alertas de caducidad |
| **Estimación** | 5 puntos |
| **Sprint planificado** | Sprint 4 |

## Historia de usuario

Como gerente, quiero generar un reporte en PDF de los lotes caducados que todavía tienen existencias, para identificar los productos que deben retirarse del inventario.

## Criterios de aceptación (Gherkin)

### Escenario 1: Generar el reporte de lotes caducados

```gherkin
Dado que el gerente ha iniciado sesión y existen lotes con unidades disponibles cuya fecha de caducidad es anterior a la fecha actual
Cuando selecciona la opción «Generar reporte de lotes caducados»
Entonces el sistema genera un PDF con un encabezado que muestra el nombre de la empresa, el título «Reporte de lotes caducados», la fecha y hora de generación y el nombre del gerente
Y por cada lote muestra el nombre y la categoría del producto, el código del lote, la fecha de caducidad (DD/MM/AAAA) y las unidades caducadas
Y muestra los lotes ordenados desde la fecha de caducidad más antigua hasta la más reciente
Y al final muestra el total de lotes caducados y el total de unidades caducadas
Y no modifica las unidades disponibles de ningún lote.
```

### Escenario 2: Sin lotes caducados

```gherkin
Dado que el gerente ha iniciado sesión y no existen lotes caducados con unidades disponibles
Cuando selecciona la opción «Generar reporte de lotes caducados»
Entonces el sistema no genera el PDF y muestra el mensaje «No hay lotes caducados con unidades disponibles»
Y no modifica las unidades disponibles de ningún lote.
```

### Escenario 3: Excluir lotes que no cumplen las condiciones

```gherkin
Dado que existen tres lotes: uno caducado con 5 unidades, otro caducado con 0 unidades y otro cuya fecha de caducidad todavía no ha llegado
Cuando el gerente genera el reporte de lotes caducados
Entonces el sistema incluye únicamente el lote caducado que tiene 5 unidades
Y excluye el lote sin unidades disponibles y el lote cuya fecha de caducidad no ha pasado.
```

### Escenario 4: Lote que caduca hoy

```gherkin
Dado que un lote tiene 6 unidades y su fecha de caducidad es la fecha actual
Cuando el gerente genera el reporte de lotes caducados
Entonces el sistema no incluye ese lote en el reporte.
```

### Escenario 5: Conservar el historial de reportes generados

```gherkin
Dado que el gerente ha iniciado sesión y existen lotes caducados con unidades disponibles
Cuando guarda el PDF generado
Entonces el sistema registra la fecha y hora de generación, el gerente responsable, la cantidad de lotes incluidos y el total de unidades caducadas
Y muestra la generación en el historial de reportes, desde la más reciente hasta la más antigua
Y no registra una generación cuando no se crea el PDF porque no existen lotes elegibles.
```

### Escenario 6: Cancelar el guardado del PDF

```gherkin
Dado que el sistema preparó el PDF de lotes caducados
Cuando el gerente pulsa «Cancelar» antes de guardar o cancela el selector de guardado del navegador
Entonces el sistema no registra la generación en el historial
Y permite volver a intentar guardar el reporte preparado.
```

## Reglas del reporte

- Se incluyen únicamente lotes cuya fecha de caducidad sea anterior a la fecha actual y que tengan más de cero unidades disponibles.
- La fecha de caducidad igual a la fecha actual no se considera caducada para este reporte.
- Los lotes se ordenan por fecha de caducidad ascendente, desde la más antigua hasta la más reciente.
- La generación del PDF es de consulta y no descuenta ni modifica existencias.
- Si no hay lotes que cumplan las condiciones, no se genera el PDF y se muestra el mensaje indicado en el escenario 2.
- Solo los PDF cuyo guardado se completó o fue confirmado explícitamente se incorporan al historial de reportes.
- Pulsar «Cancelar» antes de iniciar el guardado no crea un registro en el historial.
- En navegadores con selector de guardado, una cancelación del selector no crea un registro en el historial.
