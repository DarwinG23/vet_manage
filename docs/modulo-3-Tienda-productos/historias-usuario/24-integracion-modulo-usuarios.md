# HU-24 · Integración con el módulo de Usuarios

| Campo | Descripción |
| --- | --- |
| Actor | Administrador, Gerente, Bodeguero, Veterinario y Cajero |
| Requerimiento vinculado | Integración con el módulo de Usuarios |
| Módulo responsable | Tienda de Productos: integración; Usuarios: cuentas y autenticación |
| Dependencia | Servicio central de sesión y roles |
| Estimación | 5 puntos |

Como usuario de la Tienda de Productos, quiero ingresar con la cuenta y el rol centrales de VetManage para usar únicamente las funciones que me corresponden, sin una cuenta separada de inventario.

## Criterios de aceptación

1. Con una sesión vigente, el módulo carga roles y permisos actuales del servicio central y muestra solo las opciones autorizadas.
2. Sin sesión, no se muestra información protegida y se redirige a `/login`.
3. Sin permiso, la pantalla de inventario bloquea la opción y muestra «No tiene permisos para acceder a esta opción»; la API devuelve 403.
4. Si la sesión venció y no puede renovarse, la escritura no se completa y se solicita iniciar sesión otra vez.
5. Si el servicio de usuarios no puede validar identidad o permisos, el acceso falla cerrado y se muestra «El servicio de usuarios no está disponible. Intente más tarde».
6. Las operaciones que generan movimientos guardan el identificador del usuario autenticado. La tienda no acepta el identificador del actor desde el formulario.

## Integración implementada

El monolito expone el servicio central de cuentas/sesión como `IdentityModule`, que actúa como proveedor del módulo de Usuarios. La Tienda reutiliza `/auth/login`, `/auth/refresh` y `/auth/me`, el token de acceso en memoria, la cookie HttpOnly de renovación y el catálogo central de permisos. No crea credenciales paralelas.

En cada solicitud protegida, la API valida JWT, cuenta activa y permisos vigentes. El registro de entrada de lote usa el usuario del guard y guarda un movimiento `ENTRADA` en la misma transacción del lote y stock.

[Especificación técnica HU-24](../../../openspec/changes/hu-24-integracion-usuarios/design.md)
