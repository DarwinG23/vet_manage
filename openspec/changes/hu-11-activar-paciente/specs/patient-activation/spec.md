## ADDED Requirements

### Requirement: Activate an inactive patient
The system SHALL expose `PATCH /api/v1/pets/:patientId/activate`, protected by the permission `pets:activate`, to change a patient from `INACTIVE` to `ACTIVE`. On success it SHALL answer HTTP `200` with the message "Paciente activado exitosamente" and SHALL NOT change any other patient data.

#### Scenario: Positive - successful activation
- **WHEN** a Receptionist activates the patient "Nube Inactiva" with status `INACTIVE`
- **THEN** the status changes to `ACTIVE`, the system answers `200` with "Paciente activado exitosamente" and the name, species, breed, client and code stay the same

#### Scenario: Positive - activated patient available for appointments
- **WHEN** a Manager activates an inactive patient and then registers an appointment for that patient's client
- **THEN** the patient appears among the selectable patients and the appointment can be registered

#### Scenario: Negative - already active patient (DEF-S3-37)
- **WHEN** a Manager activates a patient that is already `ACTIVE`
- **THEN** the system answers `409` with "El paciente ya está activo" and does not write nor audit anything, like the inactivation of HU-10

### Requirement: Deactivated patient cannot be activated
The system SHALL reject the activation of a patient with status `DEACTIVATED`.

#### Scenario: Negative - deactivated patient
- **WHEN** a Receptionist sends the activation of a patient with status `DEACTIVATED`
- **THEN** the system answers `400` with "No se puede activar un paciente dado de baja", the status stays `DEACTIVATED` and no audit record is created

#### Scenario: Negative - patient not found or invalid id
- **WHEN** the patient does not exist or the id is not a UUID
- **THEN** the system answers `404` with "Paciente no encontrado" or `400` respectively

### Requirement: Activation permission by role
Only users with `pets:activate` (Receptionist and Manager) SHALL activate patients.

#### Scenario: Negative - role without permission
- **WHEN** a Veterinarian, a Veterinary Technician, a Cashier or an Administrator sends the activation
- **THEN** the system answers `403` and the status does not change

#### Scenario: Negative - no session
- **WHEN** the request has no valid session
- **THEN** the system answers `401`

### Requirement: The client must be active (Sprint 3 defects)
The system SHALL activate a patient only when its client is `ACTIVE`.

#### Scenario: Negative - client deactivated (DEF-S3-35)
- **WHEN** the client of the inactive patient is `DEACTIVATED`
- **THEN** the system answers `409` with "No se puede activar un paciente cuyo cliente está dado de baja"

#### Scenario: Negative - client inactive (DEF-S3-36)
- **WHEN** the client of the inactive patient is `INACTIVE`
- **THEN** the system answers `409` with "Active primero al cliente para poder activar a su paciente"

### Requirement: Simultaneous activations
The system SHALL lock the patient's row during the activation transaction.

#### Scenario: Three activations at the same time (DEF-S3-39)
- **WHEN** three requests activate the same inactive patient at the same time
- **THEN** one answers `200`, the others answer `409` "El paciente ya está activo" and a single audit record "Activar" is created
