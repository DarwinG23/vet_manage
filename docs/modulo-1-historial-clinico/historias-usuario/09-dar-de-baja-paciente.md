# Historia de Usuario: HU-09

| Campo | Valor |
| :--- | :--- |
| **Número** | HU-09 |
| **Actor** | Gerente |
| **Nombre historia** | Dar de baja a un Paciente |
| **Requerimientos vinculados** | RF-07 |
| **Módulo Responsable** | Módulo 1 (Historial Clínico). |

---

## Descripción

**Como** Gerente, **quiero** dar de baja a un paciente registrado, **para** retirarlo de forma definitiva de la gestión de la clínica (por ejemplo, por fallecimiento o traslado), sin eliminar físicamente sus datos y conservando su historial clínico.

---

## Criterios de aceptación (Formato Gherkin)

### Escenario 1: Baja exitosa de un paciente
*   **Dado que** el Gerente se encuentra en la ficha de un paciente con estado "Activo" o "Inactivo" y que no tiene citas pendientes.
*   **Cuando** selecciona la opción "Dar de baja", ingresa el motivo y confirma la acción.
*   **Entonces** el sistema debe cambiar el estado del paciente a "De baja".
*   **Y** debe registrar la fecha, el usuario y el motivo de la baja, y mostrar el mensaje "Paciente dado de baja exitosamente".

### Escenario 2: Confirmación y motivo obligatorios
*   **Dado que** el Gerente selecciona la opción "Dar de baja" de un paciente.
*   **Cuando** el sistema muestra la ventana de confirmación.
*   **Entonces** el sistema debe advertir que la baja es definitiva y exigir un motivo.
*   **Y** si el Gerente cancela o no ingresa el motivo, el estado del paciente no debe cambiar.

### Escenario 3: Conservar el historial clínico de un paciente dado de baja
*   **Dado que** existe un paciente dado de baja con historial clínico registrado.
*   **Cuando** el Veterinario o Técnico Veterinario accede a la información clínica del paciente.
*   **Entonces** el sistema debe conservar todos los registros anteriores sin eliminarlos.
*   **Y** debe mostrarlos en modo solo lectura, indicando el estado "De baja".

### Escenario 4: Baja de un paciente con citas pendientes
*   **Dado que** existe un paciente con una o más citas futuras en estado "Programada" o "Confirmada", o con una cita en estado "En curso".
*   **Cuando** el Gerente intenta dar de baja al paciente.
*   **Entonces** el sistema debe advertir que existen citas pendientes e impedir la baja.
*   **Y** debe indicar que las citas deben cancelarse o reprogramarse, según las reglas del módulo de Agenda de Citas, antes de completar la baja.

### Escenario 5: Impedir el agendamiento y la edición de pacientes dados de baja
*   **Dado que** existe un paciente con estado "De baja".
*   **Cuando** el Recepcionista, Gerente o Veterinario intenta seleccionarlo en el agendamiento de una nueva cita o intenta modificar sus datos.
*   **Entonces** el sistema debe excluirlo de los pacientes disponibles para el agendamiento.
*   **Y** debe impedir la modificación de sus datos y la reactivación desde el sistema.

### Escenario 6: Restricción de la acción según el rol
*   **Dado que** el Recepcionista, el Veterinario o el Técnico Veterinario accede a la ficha de un paciente.
*   **Cuando** el sistema muestra las acciones disponibles.
*   **Entonces** el sistema no debe mostrar la opción "Dar de baja".
