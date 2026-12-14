# Design — HU-24

## Current integration contract

`IdentityModule` is the Users/session provider in the current monolith. Login returns a short-lived access token and user profile; refresh uses an HttpOnly cookie. `/auth/me` and each protected request resolve the active user and current permissions from Identity. The UI keeps the access token in memory and refreshes from the provider. The Inventory module must not accept a user ID supplied by the client.

## Failure behavior

- Invalid, missing, inactive, or expired session remains HTTP 401.
- A failed Identity database/service lookup returns HTTP 503 with `El servicio de usuarios no está disponible. Intente más tarde`.
- The frontend distinguishes a refresh service failure from an absent/expired cookie, displays an access-blocked 503 message, and does not render protected routes.
- Permission lookup failure is also HTTP 503; missing permission is HTTP 403.

## Actor attribution

For batch entry, pass `request.user.id` from the JWT guard through the controller to the service. In the existing Prisma transaction that creates `Batch` and increments `Product.stock`, create `InventoryMovement` type `ENTRADA` with quantity, `stockBefore = 0`, `stockAfter = initialQuantity`, and authenticated `userId`. Reuse the UML classes; no new user/session fields are added to product or batch.

Sales, returns, clinical-use, write-off, and manual adjustment already receive the authenticated actor. Keep their existing attribution and role checks.

## Verification

Test access token recovery, no-session redirect, 403 route rendering, 503 Identity failure, API guard failures, and batch entry actor/movement within the transaction. Run API/frontend tests, builds, lint, OpenSpec validation, and Prisma validation.
