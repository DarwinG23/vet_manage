## ADDED Requirements

### Requirement: Register a vaccination
The system SHALL expose `POST /api/v1/pets/:patientId/vaccinations`, protected by the permission `vaccinations:create`, with `applicationDate` (`DD-MM-AAAA`), `vaccineId`, `lot`, `dose` and, optionally, `nextDoseDate` (`DD-MM-AAAA`) and `observations`. On success it SHALL store the vaccination with the vaccine name and the laboratory taken from the selected vaccine, and answer HTTP `201` with the message "Vacunación registrada exitosamente".

#### Scenario: Positive - registration with valid data
- **WHEN** a Veterinarian registers for an active patient the application date "15-05-2026", the vaccine "Rabia", the lot "A123" and the dose "1 ml"
- **THEN** the vaccination is stored with the laboratory of the selected vaccine, the system answers `201` with "Vacunación registrada exitosamente" and the vaccination appears in `GET /pets/:patientId/vaccinations`

#### Scenario: Positive - without optional fields
- **WHEN** a Veterinary Technician registers a vaccination without `nextDoseDate` nor `observations`
- **THEN** the vaccination is stored with those fields empty and the system answers `201`

### Requirement: Available vaccines
The system SHALL expose `GET /api/v1/vaccinations/vaccines`, protected by `vaccinations:create`, returning the vaccines that can be selected, each with id, name and laboratory. The services SHALL obtain them only through the `VaccineCatalog` interface. Until the inventory module (Module 3) exposes its products, the catalog SHALL be a fixed list in the API; replacing it SHALL NOT require changes in the registration service or in the screen.

#### Scenario: Positive - list of vaccines
- **WHEN** a Veterinary Technician requests the vaccines
- **THEN** the system returns each vaccine of the catalog with its id, name and laboratory

#### Scenario: Negative - vaccine not available
- **WHEN** the registration sends a `vaccineId` that is not in the catalog
- **THEN** the system answers `400` with "La vacuna seleccionada no está disponible" and nothing is stored

### Requirement: Required fields
The application date, the vaccine, the lot and the dose SHALL be required.

#### Scenario: Negative - required fields empty
- **WHEN** the registration leaves the application date, the vaccine, the lot or the dose empty
- **THEN** the system answers `400` with "Por favor, complete todos los campos obligatorios", lists the empty fields and stores nothing

### Requirement: Application date
The application date SHALL be a real date in `DD-MM-AAAA`, not later than today in the clinic time zone and not earlier than the patient's birth date.

#### Scenario: Negative - future application date
- **WHEN** the application date is tomorrow
- **THEN** the system answers `400` with "La fecha de aplicación no puede ser posterior a la fecha actual" and indicates `applicationDate`

#### Scenario: Boundary - application date today
- **WHEN** the application date is today
- **THEN** the vaccination is stored

#### Scenario: Negative - invalid or earlier than birth
- **WHEN** the application date is "31-02-2026", "2026/05/15" or earlier than the patient's birth date
- **THEN** the system answers `400` with "Fecha de aplicación inválida" or "La fecha de aplicación no puede ser anterior a la fecha de nacimiento del paciente"

#### Scenario: Boundary - application date equal to the birth date
- **WHEN** the application date is the same day as the patient's birth date
- **THEN** the vaccination is stored

### Requirement: Next vaccine date
When the next vaccine date is sent, it SHALL be later than the application date.

#### Scenario: Negative - next date equal to or earlier than the application
- **WHEN** the next vaccine date is the same day as the application date or earlier
- **THEN** the system answers `400` with "La fecha de la próxima vacuna debe ser posterior a la fecha de aplicación" and indicates `nextDoseDate`

#### Scenario: Boundary - next date one day later
- **WHEN** the next vaccine date is the day after the application date
- **THEN** the vaccination is stored

### Requirement: Dose format
The dose SHALL be an amount greater than zero and up to 9999.99 followed by one of the units `ml`, `mg`, `tableta` or `dosis`.

#### Scenario: Negative - invalid dose
- **WHEN** the dose is "0 ml", "abc", "1" or "-1 ml"
- **THEN** the system answers `400` with "La dosis debe ser una cantidad mayor a cero con su unidad (ml, mg, tableta o dosis)" and indicates `dose`

#### Scenario: Boundary - smallest and largest dose
- **WHEN** the dose is "0,01 ml" or "9999.99 mg"
- **THEN** the vaccination is stored
- **AND WHEN** the dose is "10000 ml"
- **THEN** the system answers `400` with the dose message

### Requirement: Lot format
The lot SHALL contain only letters, numbers and hyphens, with 1 to 20 characters.

#### Scenario: Negative - spaces or symbols
- **WHEN** the lot is "A 12#"
- **THEN** the system answers `400` with "El lote solo admite letras, números y guiones, hasta 20 caracteres" and indicates `lot`

#### Scenario: Boundary - 20 and 21 characters
- **WHEN** the lot has 20 characters
- **THEN** the vaccination is stored
- **AND WHEN** it has 21 characters
- **THEN** the system answers `400` with the lot message

### Requirement: Observations length
The observations SHALL have at most 500 characters.

#### Scenario: Boundary - 500 and 501 characters
- **WHEN** the observations have 500 characters
- **THEN** the vaccination is stored
- **AND WHEN** they have 501 characters
- **THEN** the system answers `400` with "Las observaciones no pueden superar 500 caracteres"

### Requirement: Responsible user and registration time
The system SHALL store as responsible the user of the session and as registration time the server time. The request SHALL NOT be able to set them.

#### Scenario: Positive - automatic responsible and time
- **WHEN** the Veterinarian "Valeria Veterinaria QA" registers a vaccination
- **THEN** the vaccination stores her as responsible and the registration date and time, and the response includes her full name

#### Scenario: Negative - attempt to set them manually
- **WHEN** the request includes `appliedById` or `createdAt`
- **THEN** the system answers `400` and stores nothing

### Requirement: Only active patients
The system SHALL register vaccinations only for patients with status `ACTIVE`.

#### Scenario: Negative - inactive or deactivated patient
- **WHEN** the patient is `INACTIVE` or `DEACTIVATED`
- **THEN** the system answers `409` with "Solo se pueden registrar vacunaciones de pacientes activos"

#### Scenario: Negative - patient not found
- **WHEN** the patient does not exist
- **THEN** the system answers `404` with "Paciente no encontrado"

### Requirement: Vaccination permissions by role
Only users with `vaccinations:create` (Veterinarian and Veterinary Technician) SHALL register vaccinations, and only users with `vaccinations:read` SHALL list them.

#### Scenario: Negative - role without permission
- **WHEN** a Receptionist, a Manager, a Cashier or an Administrator registers a vaccination
- **THEN** the system answers `403` and stores nothing

#### Scenario: Negative - no session
- **WHEN** the request has no valid session
- **THEN** the system answers `401`

### Requirement: Vaccines of the patient's species (Sprint 3 defects)
Each vaccine of the catalog SHALL indicate the species it applies to (or any species). `GET /api/v1/vaccinations/vaccines?patientId=` SHALL return only the vaccines of the patient's species, and the registration and the edition SHALL reject a vaccine of another species.

#### Scenario: Negative - vaccine of another species (DEF-S3-47)
- **WHEN** a Veterinarian registers "Triple felina" for a canine patient
- **THEN** the system answers `400` with "La vacuna seleccionada no corresponde a la especie del paciente" and the vaccine is not offered in the list for that patient

### Requirement: No identical vaccinations
The system SHALL reject a registration or edition that leaves two vaccinations of the same patient with the same vaccine, application date and lot. The check SHALL run inside the transaction with a per-patient lock.

#### Scenario: Negative - identical vaccination (DEF-S3-48)
- **WHEN** a vaccination with the same vaccine, application date and lot already exists for the patient
- **THEN** the system answers `409` with "Ya existe una vacunación con la misma vacuna, fecha de aplicación y lote para este paciente" and nothing is stored
