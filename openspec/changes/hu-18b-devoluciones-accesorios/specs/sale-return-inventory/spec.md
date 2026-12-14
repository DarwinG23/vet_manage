## ADDED Requirements

### Requirement: Inventory effects of accessory returns
The system SHALL accept sale returns only for products in the Accesorios category and SHALL atomically record each accepted return with its inventory effect and movement history.

#### Scenario: Return an item fit for resale
- **WHEN** an authenticated bodeguero returns an accessory marked Apto para venta
- **THEN** the system increases the selected batch availability by the returned quantity and records the before and resulting balances in a Devolución de venta movement.

#### Scenario: Return an item unfit for resale
- **WHEN** an authenticated bodeguero returns an accessory marked No apto para venta
- **THEN** the system records the return and movement while leaving the batch's available quantity unchanged.

#### Scenario: Reject a non-accessory return
- **WHEN** a return is requested for a product outside the Accesorios category
- **THEN** the system rejects the request without creating a return, changing stock, or creating a movement.

#### Scenario: Consult return movement history
- **WHEN** an authorized user filters inventory history for Devolución de venta
- **THEN** the history shows product, batch, quantity, stock before and after, date and time, responsible user, and return reason.

#### Scenario: Retry an accepted return
- **WHEN** the same accepted request is retried with its idempotency key
- **THEN** the system returns the original result without increasing stock or adding a second movement.
