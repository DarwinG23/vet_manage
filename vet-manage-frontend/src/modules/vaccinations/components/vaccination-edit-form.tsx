import { useEffect, useState, type FormEvent } from 'react';
import { apiFieldErrors, generalMessage } from '../../../common/validation/form-errors';
import { ApiError } from '../../../infrastructure/api/http-client';
import {
  emptyVaccinationForm,
  formatRegisteredAt,
  formatWeight,
  maskDate,
  OBSERVATIONS_MAX,
  vaccinationToForm,
  VACCINE_SELECTOR_PENDING_NOTICE,
  validateVaccination,
  VACCINATION_MESSAGES,
  type VaccinationField,
  type VaccinationFieldErrors,
  type VaccinationFormInput,
  isDoseDraft,
} from '../schemas/vaccination';
import { vaccinationsApi } from '../services/vaccinations-api';
import type { UpdateVaccinationDraft, Vaccination, VaccineOption } from '../types';
import { FormField } from './vaccination-form';

const FIELDS = new Set<string>(Object.keys(emptyVaccinationForm));

type Props = {
  patientId: string;
  patientName: string;
  birthDate: string;
  weightKg: number;
  vaccination: Vaccination;
  // Debe rechazar con el error de la API para mostrarlo en el formulario.
  onSubmit: (draft: UpdateVaccinationDraft) => Promise<void>;
  onCancel: () => void;
};

const sameInput = (a: VaccinationFormInput, b: VaccinationFormInput) =>
  (Object.keys(a) as VaccinationField[]).every((field) => a[field].trim() === b[field].trim());

// Edición de una vacunación (HU-22). El responsable y la fecha de registro son de solo lectura.
export function VaccinationEditForm({ patientId, patientName, birthDate, weightKg, vaccination, onSubmit, onCancel }: Props) {
  const [form, setForm] = useState<VaccinationFormInput>(() => vaccinationToForm(vaccination, []));
  const [initial, setInitial] = useState<VaccinationFormInput>(() => vaccinationToForm(vaccination, []));
  const [errors, setErrors] = useState<VaccinationFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [vaccines, setVaccines] = useState<VaccineOption[]>([]);
  const [vaccinesState, setVaccinesState] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    let active = true;
    vaccinationsApi
      .listVaccines(patientId)
      .then((found) => {
        if (!active) return;
        setVaccines(found);
        setVaccinesState('ready');
        const matched = vaccinationToForm(vaccination, found);
        setForm((current) => (current.vaccineId ? current : matched));
        setInitial(matched);
      })
      .catch(() => { if (active) setVaccinesState('error'); });
    return () => { active = false; };
  }, [patientId, vaccination]);

  const update = (field: VaccinationField, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
    setFormError(null);
  };

  const laboratory = vaccines.find((vaccine) => vaccine.id === form.vaccineId)?.laboratory ?? '';

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (sameInput(form, initial)) {
      setFormError(VACCINATION_MESSAGES.noChanges);
      return;
    }
    const validation = validateVaccination(form, birthDate, new Date(), { context: 'edit' });
    if (!validation.valid) {
      setErrors(validation.errors);
      // Un error de un solo campo se muestra bajo ese campo, sin repetirlo como mensaje general.
      setFormError(generalMessage(validation.errors, validation.message));
      return;
    }
    setErrors({});
    setFormError(null);
    setSaving(true);
    try {
      await onSubmit(validation.value);
      setInitial({ ...form });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'No se pudo actualizar la vacunación';
      if (cause instanceof ApiError) {
        // Bajo el campo si el API señala uno solo; si señala varios (p. ej., un duplicado), solo como mensaje general.
        const fieldErrors = apiFieldErrors<VaccinationField>(cause.errors, FIELDS, message);
        setErrors(fieldErrors);
        setFormError(generalMessage(fieldErrors, message));
      } else {
        setFormError(message);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="vaccination-form" onSubmit={(event) => void handleSubmit(event)} noValidate aria-label="Editar vacunación">
      <header className="vaccination-form__header">
        <div>
          <strong>Editar vacunación</strong>
          <span>{patientName}</span>
        </div>
        <span className="vaccination-form__weight">Peso vigente: {formatWeight(weightKg)}</span>
      </header>

      <div className="vaccination-form__meta" role="group" aria-label="Datos de auditoría">
        <span><b>Responsable:</b> {vaccination.appliedBy.fullName}</span>
        <span><b>Registrado:</b> {formatRegisteredAt(vaccination.registeredAt)}</span>
      </div>

      <div className="vaccination-form__grid">
        <FormField id="vaccination-edit-vaccine" label="Vacuna" required error={errors.vaccineId}>
          <select id="vaccination-edit-vaccine" value={form.vaccineId} disabled={saving || vaccinesState !== 'ready'}
            aria-invalid={Boolean(errors.vaccineId)} onChange={(event) => update('vaccineId', event.target.value)}>
            <option value="">
              {vaccinesState === 'loading' ? 'Cargando vacunas...' : vaccinesState === 'error' ? 'No se pudieron cargar las vacunas' : 'Selecciona una vacuna'}
            </option>
            {vaccines.map((vaccine) => <option key={vaccine.id} value={vaccine.id}>{vaccine.name}</option>)}
          </select>
        </FormField>

        <FormField id="vaccination-edit-laboratory" label="Laboratorio" required>
          <input id="vaccination-edit-laboratory" value={laboratory} readOnly placeholder="Se completa con la vacuna" />
        </FormField>

        <p className="vaccination-form__pending" role="note">{VACCINE_SELECTOR_PENDING_NOTICE}</p>

        <FormField id="vaccination-edit-application-date" label="Fecha de aplicación" required error={errors.applicationDate}>
          <input id="vaccination-edit-application-date" value={form.applicationDate} inputMode="numeric" placeholder="DD-MM-AAAA"
            maxLength={10} disabled={saving} aria-invalid={Boolean(errors.applicationDate)}
            onChange={(event) => update('applicationDate', maskDate(event.target.value))} />
        </FormField>

        <FormField id="vaccination-edit-lot" label="Lote" required error={errors.lot}>
          <input id="vaccination-edit-lot" value={form.lot} maxLength={20} placeholder="Ej. A123" disabled={saving}
            aria-invalid={Boolean(errors.lot)} onChange={(event) => update('lot', event.target.value)} />
        </FormField>

        <FormField id="vaccination-edit-dose" label="Dosis" required error={errors.dose}>
          <input id="vaccination-edit-dose" value={form.dose} placeholder="Ej. 1 ml" disabled={saving}
            aria-invalid={Boolean(errors.dose)} onChange={(event) => { if (isDoseDraft(event.target.value)) update('dose', event.target.value); }} />
        </FormField>

        <FormField id="vaccination-edit-next-dose" label="Próxima vacuna" optional error={errors.nextDoseDate}>
          <input id="vaccination-edit-next-dose" value={form.nextDoseDate} inputMode="numeric" placeholder="DD-MM-AAAA"
            maxLength={10} disabled={saving} aria-invalid={Boolean(errors.nextDoseDate)}
            onChange={(event) => update('nextDoseDate', maskDate(event.target.value))} />
        </FormField>

        <FormField id="vaccination-edit-observations" label="Observaciones" optional error={errors.observations} wide>
          <textarea id="vaccination-edit-observations" value={form.observations} rows={2} maxLength={OBSERVATIONS_MAX}
            disabled={saving} aria-invalid={Boolean(errors.observations)}
            onChange={(event) => update('observations', event.target.value)} />
        </FormField>
      </div>

      {formError && <p className="field-error" role="alert">{formError}</p>}

      <div className="vaccination-form__actions">
        <button type="button" className="button button--ghost" onClick={onCancel} disabled={saving}>Cancelar</button>
        <button type="submit" className="button button--primary" disabled={saving}>{saving ? 'Guardando...' : 'Guardar cambios'}</button>
      </div>
    </form>
  );
}
