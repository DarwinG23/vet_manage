# Design — HU-18b

## Existing model

Reuse `ProductReturn` as the return record, `Batch` as the stock balance, and `InventoryMovement` as the audit/history row. `InventoryMovementType` currently lacks the UML's “devolución de venta” value, so add that enum value and its database migration. Do not introduce a new entity.

## Transaction flow

`SaleReturnsController` obtains `request.user.id` from the existing JWT session. `SaleReturnsService.register` locks the sale, validates the confirmed sale and accessory category, validates remaining returnable quantity, then in one Prisma transaction:

1. Read the selected batch balance.
2. Create the `ProductReturn` with its actor and condition.
3. Increment batch stock only for `Apto para venta`.
4. Create an `InventoryMovement` with `DEVOLUCION_VENTA`, returned quantity, exact before/after balances, reason, actor, and batch.

Return retries with the same idempotency key must not duplicate the return or inventory movement. Stock changes should use an atomic increment after the batch has been locked, while movement snapshots use the locked balance.

## History surface

Extend the current inventory movement query/response and frontend labels only as needed to represent the new enum value. Preserve current pagination and filters.

## Verification

Unit/service tests cover saleable and non-saleable returns, unauthorized product category, stock snapshots, actor and idempotent retries. API tests cover persisted history. Run targeted API/frontend checks and build/lint for changed packages.
