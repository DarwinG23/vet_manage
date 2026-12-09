## ADDED Requirements

### Requirement: Edit action in the patient record
The patient record in `/pets` SHALL show the button «Editar» only to users with `pets:update` and only when the patient status is not `DEACTIVATED`.

#### Scenario: Positive - edit available
- **WHEN** a Receptionist opens the record of an active or inactive patient
- **THEN** the record shows «Editar»

#### Scenario: Negative - deactivated patient
- **WHEN** a Manager opens the record of a patient with status «De baja»
- **THEN** the record does not show «Editar» and the data stay read-only

#### Scenario: Negative - Veterinary Technician
- **WHEN** a Veterinary Technician opens a patient record
- **THEN** the record does not show «Editar» and only allows consulting the data

### Requirement: Edit form
The edit form SHALL load the current data, show the patient code and the client in read-only mode and apply the same client-side rules as the registration form before sending. It SHALL send only the modified fields.

#### Scenario: Positive - save changes
- **WHEN** the user changes the weight and presses «Guardar»
- **THEN** the form sends only `weightKg`, shows «Datos del paciente actualizados exitosamente» and the record shows the new weight

#### Scenario: Positive - code and client read-only
- **WHEN** the edit form opens
- **THEN** the code and the client are shown as text, not as editable fields

#### Scenario: Negative - required field empty
- **WHEN** the user clears the name and presses «Guardar»
- **THEN** no request is sent, the field is highlighted and «Por favor, complete todos los campos obligatorios» is shown

#### Scenario: Negative - API rejects the change
- **WHEN** the API answers an error
- **THEN** the form stays open with the entered data and shows the API message

#### Scenario: Positive - cancel
- **WHEN** the user presses «Cancelar»
- **THEN** the form closes without sending a request and the record keeps the previous data

### Requirement: Safer edit interactions (Sprint 3 defects)
The patient record and the edit form SHALL NOT close when the user clicks outside them, and the weight and height fields SHALL accept only digits and one decimal separator with up to 2 decimals while typing. The button «Editar» SHALL NOT be shown when the patient's client is «De baja».

#### Scenario: Click outside (DEF-S3-25)
- **WHEN** the user clicks outside the record or outside «Editar paciente» after typing a new name
- **THEN** the window stays open and keeps the typed name

#### Scenario: Letters in weight or height (DEF-S3-26)
- **WHEN** the user types "abc" in «Peso (kg)» or "xyz" in «Talla (cm)»
- **THEN** the fields stay empty

#### Scenario: Each error shown once (QA retest, Sprint 3)
- **WHEN** a value breaks the rule of a single field (e.g. birth date "01-01-1900" or weight "1500,01")
- **THEN** the message that names the error is shown only under that field, and it is not repeated as a general message
- **AND WHEN** an error is not tied to a single field (e.g. missing required fields)
- **THEN** each field shows «Campo obligatorio» and the general message «Por favor, complete todos los campos obligatorios» is shown once

#### Scenario: Client deactivated (DEF-S3-23)
- **WHEN** the user opens the record of a patient whose client is «De baja»
- **THEN** «Editar» is not shown and the record shows the client status
