## ADDED Requirements

### Requirement: Update patient data
The system SHALL expose `PATCH /api/v1/pets/:patientId`, protected by the permission `pets:update`, to update these fields of a patient: `name`, `speciesId`, `breedId`, `gender`, `color`, `birthDate` (`DD-MM-AAAA`), `weightKg`, `heightCm` and `reproductiveStatus`. A field that is not sent SHALL keep its stored value. On success the system SHALL answer HTTP `200` with the message "Datos del paciente actualizados exitosamente" and the updated patient, keeping its client and its code.

#### Scenario: Positive - successful update
- **WHEN** a Receptionist changes the name of an active patient from "Firulais" to "Firulais Jr." and saves
- **THEN** the patient is stored with the new name, the same client and the same code, and the system answers `200` with "Datos del paciente actualizados exitosamente"

#### Scenario: Positive - only weight, height and reproductive status
- **WHEN** a Veterinarian sends only `weightKg` 12.5, `heightCm` 45 and `reproductiveStatus` "STERILIZED"
- **THEN** only those three fields change and all the other fields keep their values

#### Scenario: Positive - optional color left empty
- **WHEN** a Manager sends `color` empty together with valid required fields
- **THEN** the update is accepted, the color is stored as empty and the client association is kept

#### Scenario: Positive - inactive patient can be edited
- **WHEN** a Receptionist updates the weight of a patient with status `INACTIVE`
- **THEN** the update is accepted and the status stays `INACTIVE`

#### Scenario: Positive - no changes
- **WHEN** the request sends the same values that are already stored
- **THEN** the system answers `200` with the same message and does not write nor audit anything

### Requirement: Validation without partial changes
The system SHALL validate every sent field before writing and SHALL NOT apply any change when one field is invalid. It SHALL reuse the rules and messages of the patient registration (HU-07).

#### Scenario: Negative - required field emptied
- **WHEN** the request sends `name` as "" or only spaces
- **THEN** the system answers `400` with "Por favor, complete todos los campos obligatorios", lists the empty fields and keeps the previous data

#### Scenario: Negative - invalid birth date
- **WHEN** the request sends `birthDate` "31-02-2024", a future date or "2024/01/10"
- **THEN** the system answers `400` with "Fecha de nacimiento inválida" and keeps the previous birth date and all the other data

#### Scenario: Negative - invalid weight or height without partial changes
- **WHEN** the request sends a valid new name together with `weightKg` 0, a negative value or "abc"
- **THEN** the system answers `400` with "El peso y la talla deben ser valores numéricos mayores que cero", indicates `weightKg` as the invalid field and does not store the new name either

#### Scenario: Boundary - weight and height limits
- **WHEN** the request sends `weightKg` 0.01, `weightKg` 1500 or `heightCm` 300
- **THEN** the update is accepted
- **AND WHEN** it sends `weightKg` 1500.01 or `heightCm` 300.01
- **THEN** the system answers `400` with "El peso no puede superar 1500 kg" or "La talla no puede superar 300 cm" (DEF-S3-22; also applies to the registration)

#### Scenario: Boundary - name and color length
- **WHEN** the request sends a name of 100 characters and a color of 50 characters
- **THEN** the update is accepted
- **AND WHEN** it sends a name of 101 characters or a color of 51 characters
- **THEN** the system answers `400` with "El nombre no puede exceder los 100 caracteres" or "El color no puede exceder los 50 caracteres"

#### Scenario: Boundary - birth date today and tomorrow
- **WHEN** the request sends today's date in the clinic time zone as `birthDate`
- **THEN** the update is accepted
- **AND WHEN** it sends tomorrow's date
- **THEN** the system answers `400` with "Fecha de nacimiento inválida"

#### Scenario: Negative - new species or breed not available
- **WHEN** the request changes the breed to one that is inactive, does not exist or does not belong to the patient's species
- **THEN** the system answers `409` with "La raza seleccionada no está disponible", `404` with "La raza seleccionada no existe" or `400` with "La raza no corresponde a la especie seleccionada" (the same codes as the registration)

#### Scenario: Positive - current inactive breed is kept
- **WHEN** the patient's current breed was inactivated after the registration and the request only changes the weight
- **THEN** the update is accepted and the breed is kept

### Requirement: Fields that cannot be changed
The client association and the patient code SHALL NOT change through this endpoint. A request that includes `clientId`, `code` or `status` SHALL be rejected with `400` and nothing SHALL be written.

#### Scenario: Negative - attempt to change the client or code
- **WHEN** the request includes `clientId` or `code`
- **THEN** the system answers `400` and the patient keeps its client and code

### Requirement: Only active or inactive patients
The system SHALL update only patients with status `ACTIVE` or `INACTIVE`.

#### Scenario: Negative - deactivated patient
- **WHEN** the request targets a patient with status `DEACTIVATED`
- **THEN** the system answers `409` with "No se puede editar un paciente dado de baja" and nothing changes

#### Scenario: Negative - patient not found or invalid id
- **WHEN** the patient does not exist or the id is not a UUID
- **THEN** the system answers `404` with "Paciente no encontrado" or `400` respectively

### Requirement: Update permission by role
Only users with `pets:update` (Receptionist, Manager and Veterinarian) SHALL update patients.

#### Scenario: Negative - role without permission
- **WHEN** a Veterinary Technician, a Cashier or an Administrator sends the request
- **THEN** the system answers `403` and nothing changes

#### Scenario: Negative - no session
- **WHEN** the request has no valid session
- **THEN** the system answers `401`

### Requirement: Realistic patient data (Sprint 3 defects)
The system SHALL reject, both when registering and when updating a patient, with a message that names the kind of error: a birth date earlier than 50 years before today in the clinic time zone, a name with characters other than letters, numbers, spaces, periods, hyphens and apostrophes, and a color with characters other than letters, spaces, commas, hyphens and slashes.

#### Scenario: Boundary - birth date 50 years ago (DEF-S3-24)
- **WHEN** the birth date is exactly 50 years before today
- **THEN** it is accepted
- **AND WHEN** it is one day earlier
- **THEN** the system answers `400` with "La fecha de nacimiento supera la edad máxima permitida de 50 años"
- **AND WHEN** it is "01-01-1900"
- **THEN** the system answers `400` with "La fecha de nacimiento supera la edad máxima permitida de 50 años (el paciente tendría 126 años)"

#### Scenario: Negative - future or non-existent birth date
- **WHEN** the birth date is after today
- **THEN** the system answers `400` with "La fecha de nacimiento no puede ser posterior a la fecha actual"
- **AND WHEN** the birth date does not exist (e.g. "31-02-2024") or does not follow DD-MM-YYYY
- **THEN** the system answers `400` with "Fecha de nacimiento inválida"

#### Scenario: Negative - symbols in name or color (DEF-S3-27)
- **WHEN** the name is "Luna@@" or the color is "Blanco@@"
- **THEN** the system answers `400` with "El nombre solo admite letras, números, espacios, puntos, guiones y apóstrofos" or "El color solo admite letras, espacios, comas, guiones y barras"

### Requirement: Patients of a deactivated client are read-only
The system SHALL reject the update of a patient whose client is `DEACTIVATED`.

#### Scenario: Negative - client deactivated (DEF-S3-23)
- **WHEN** the patient's client has status `DEACTIVATED`
- **THEN** the system answers `409` with "No se puede editar un paciente cuyo cliente está dado de baja" and nothing changes

### Requirement: Simultaneous identical updates
The system SHALL lock the patient's row during the update transaction, so that simultaneous identical requests apply the change once and create a single audit record.

#### Scenario: Two identical requests at the same time (DEF-S3-29)
- **WHEN** two requests change the weight of the same patient from 14 to 13 at the same time
- **THEN** both answer `200`, the weight is 13 and only one audit record "Actualizar" is created
