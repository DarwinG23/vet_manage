# Tasks

## Layer 0 — Existing contract and schema
- [x] 0.1 Verify the current schema, migration conventions, movement query/response, and HU-18a tests.

## Layer 1 — Persistence and business rules
- [x] 1.1 Add `DEVOLUCION_VENTA` to the existing movement enum and create its migration.
- [x] 1.2 Validate Accesorios on the authoritative backend path.
- [x] 1.3 Atomically persist return, conditional batch stock update, and movement snapshot with the authenticated actor.
- [x] 1.4 Ensure idempotent retries do not duplicate stock or movement changes.

## Layer 2 — History visibility
- [x] 2.1 Include return movements in the existing inventory movement history and labels.
- [x] 2.2 Add focused tests for movement filters and displayed snapshots.

## Layer 3 — Verification
- [x] 3.1 Add tests for apto/no apto, category rejection, stock snapshots, user attribution, and idempotency. PostgreSQL HTTP tests require `INVENTORY_TEST_DATABASE_URL` to execute.
- [x] 3.2 Run relevant API/frontend checks plus builds/lints.

## Parallelization plan

Work is sequential through Layer 1 because schema and transaction behavior form one contract. Layer 2 can start after the enum and movement data shape are confirmed. Verification follows integration.
