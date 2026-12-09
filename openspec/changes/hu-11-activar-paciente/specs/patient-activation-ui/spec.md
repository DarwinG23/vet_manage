## ADDED Requirements

### Requirement: Activate action in the patient record
The patient record in `/pets` SHALL show the button «Activar» only to users with `pets:activate` and only for patients with status «Inactivo». Pressing it SHALL open a confirmation that shows the transition «Inactivo → Activo».

#### Scenario: Positive - activation confirmed
- **WHEN** a Receptionist opens the record of an inactive patient, presses «Activar» and confirms
- **THEN** the record and the list show «Activo» and the message «Paciente activado exitosamente» is shown

#### Scenario: Positive - activation cancelled
- **WHEN** the user presses «Activar» and then «Cancelar»
- **THEN** no request is sent and the patient stays «Inactivo»

#### Scenario: Negative - deactivated or active patient
- **WHEN** the user opens the record of a patient «De baja» or «Activo»
- **THEN** the record does not show «Activar»

#### Scenario: Negative - role without permission
- **WHEN** a Veterinarian or a Veterinary Technician opens the record of an inactive patient
- **THEN** the record does not show «Activar»

#### Scenario: Negative - API error
- **WHEN** the API rejects the activation
- **THEN** the patient keeps its status and the API message is shown

### Requirement: Status actions together and client status (Sprint 3 defects)
«Activar» SHALL be shown in the column «Acciones» of the patient list, as well as in the section «Acciones del paciente» of the patient record (next to «Inactivar», design integrated with HU-23). Activating from the list SHALL use the same confirmation and SHALL update the row without opening the record. When the client is not active, neither the list nor the record SHALL show «Activar», and the record SHALL explain why.

#### Scenario: Activar in the list (DEF-S3-38)
- **WHEN** a Receptionist sees an inactive patient with an active client in the list and presses «Activar» in the column «Acciones» and confirms
- **THEN** the row shows «Activo» without opening the record and «Activar» is no longer shown for that row

#### Scenario: Activar and Inactivar in the same section of the record
- **WHEN** a Receptionist opens the record of an inactive patient with an active client
- **THEN** «Activar» is shown in «Acciones del paciente», the same section where an active patient shows «Inactivar»

#### Scenario: Client not active (DEF-S3-35, DEF-S3-36)
- **WHEN** the record of an inactive patient belongs to a client «De baja» or «Inactivo»
- **THEN** «Activar» is not shown in the list nor in the record, and the record explains that the client must be active
