## ADDED Requirements

### Requirement: Use the central user session and permissions
The Inventory module SHALL trust only the active session and current permissions supplied by the central Users/Identity module, deny protected access when validation is unavailable, and attribute inventory movements to the authenticated user.

#### Scenario: Enter with a valid central session
- **WHEN** an active user with a valid session opens the Inventory module
- **THEN** the application loads the user's current roles and permissions and exposes only permitted functions.

#### Scenario: Deny access without a session
- **WHEN** an unauthenticated person opens a protected Inventory route or API
- **THEN** no protected data or mutation is allowed and the frontend directs the person to the central login.

#### Scenario: Deny a function without its permission
- **WHEN** a signed-in user calls an Inventory operation without its required permission
- **THEN** the API returns 403 and the frontend does not render the protected function.

#### Scenario: Request sign-in after session expiry
- **WHEN** an expired session cannot be refreshed while a user attempts to save an inventory change
- **THEN** the change is rejected and the user is redirected to the central login.

#### Scenario: Fail closed while the Users service is unavailable
- **WHEN** Identity cannot validate a user or their permissions
- **THEN** access is denied and the system reports “El servicio de usuarios no está disponible. Intente más tarde”.

#### Scenario: Attribute inventory entry to the signed-in user
- **WHEN** a bodeguero registers a batch with a valid session
- **THEN** the batch entry and its inventory movement are committed together and the movement records the authenticated user ID.
