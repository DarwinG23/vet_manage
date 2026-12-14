# Tasks

## Layer 0 — Confirm existing integration
- [x] 0.1 Trace login, refresh, permission guards, protected inventory routes, and movement actor attribution.

## Layer 1 — Identity availability and fail-closed behavior
- [x] 1.1 Return a clear 503 when Identity user/permission validation is unavailable.
- [x] 1.2 Distinguish unavailable session service from no/expired refresh session in the frontend.
- [x] 1.3 Preserve 401 for invalid sessions and 403 for missing permissions.

## Layer 2 — Inventory actor integration
- [x] 2.1 Pass the authenticated user into batch entry and record the `ENTRADA` movement transactionally.
- [x] 2.2 Verify stock-writing endpoints retain the authenticated actor and server-side permission checks.

## Layer 3 — Verification
- [x] 3.1 Test session recovery, anonymous access/permission handling, service outage, and actor attribution.
- [x] 3.2 Run full API/frontend test suites, builds, lint, and strict spec validation.

## Parallelization plan

Implement sequentially because UI session states depend on the backend outage contract, and actor attribution depends on the existing inventory transaction/schema. Verify after both layers are integrated.
