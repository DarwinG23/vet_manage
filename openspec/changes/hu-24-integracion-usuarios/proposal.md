# HU-24 — Integración con el módulo de Usuarios

## Why

La Tienda debe usar la sesión central de VetManage y sus permisos vigentes. El inicio de sesión y las operaciones no pueden continuar cuando la identidad no se valida, y los movimientos deben guardar el usuario autenticado.

## Scope

- Reutilizar el servicio de sesión/autenticación y catálogo de permisos del módulo Identity/Usuarios existente en este monolito; no crear cuentas locales paralelas ni otro proveedor.
- Al fallar la validación de identidad/permisos por indisponibilidad, responder de forma cerrada con HTTP 503 y mostrar el mensaje funcional de HU-24.
- Proteger accesos anónimos, rutas sin permiso y solicitudes de escritura en backend.
- Completar la atribución de usuario y el movimiento `ENTRADA` al registrar un lote.
- Verificar que los movimientos de inventario escritos existentes usan el actor autenticado.

## Dependencies and non-goals

- Depende del servicio central de usuarios/sesión ya expuesto por Identity (`/auth/login`, `/auth/refresh`, `/auth/me`) y sus roles/permisos vigentes.
- No implementar el servicio de Usuarios, cuentas, ni roles; no cambiar el modelo de roles.
- No hacer merge a `development` ni mezclar con HU-18b.

## Success criteria

- Una sesión válida obtiene los roles y permisos centrales y solo muestra funciones autorizadas.
- Sesión ausente o expirada no permite consultar ni mutar inventario y conduce al login.
- Un permiso ausente devuelve 403 en API y la ruta queda bloqueada en UI.
- Indisponibilidad del servicio de identidad/permisos falla cerrada y se identifica como servicio no disponible.
- La entrada de lote conserva actor, saldo inicial y resultante en el historial.

## Affected surface

- API Identity guards and `ApiException`.
- Inventory batch entry controller/service and inventory movement history.
- Frontend session refresh, `AuthProvider`, and `RequireAuth`.
- No schema model is added; `InventoryMovement` is reused.
