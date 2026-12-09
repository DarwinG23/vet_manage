import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { apiFieldErrors, generalMessage } from '../../../common/validation/form-errors';
import { ApiError } from '../../../infrastructure/api/http-client';
import {
  emptyVaccinationForm,
  formatWeight,
  maskDate,
  OBSERVATIONS_MAX,
  VACCINE_SELECTOR_PENDING_NOTICE,
  validateVaccination,
  type VaccinationField,
  type VaccinationFieldErrors,
  type VaccinationFormInput,
  isDoseDraft,
} from '../schemas/vaccination';
import { vaccinationsApi } from '../services/vaccinations-api';
import type { RegisterVaccinationDraft, VaccineOption } from '../types';

const FIELDS = new Set<string>(Object.keys(emptyVaccinationForm));

type Props = {
  patientId: string;
  patientName: string;
  birthDate: string;
  weightKg: number;
  // Debe rechazar con el error de la API para mostrarlo en el formulario.
  onSubmit: (draft: RegisterVaccinationDraft) => Promise<void>;
  onCancel: () => void;
};

// Registro de vacunación (HU-21). El responsable y la fecha de registro los pone el servidor.
export function VaccinationForm({ patientId, patientName, birthDate, weightKg, onSubmit, onCancel }: Props) {
  const [form, setForm] = useState<VaccinationFormInput>(emptyVaccinationForm);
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
      })
      .catch(() => { if (active) setVaccinesState('error'); });
    return () => { active = false; };
  }, [patientId]);

  const update = (field: VaccinationField, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  };

  const laboratory = vaccines.find((vaccine) => vaccine.id === form.vaccineId)?.laboratory ?? '';

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const validation = validateVaccination(form, birthDate);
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
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'No se pudo registrar la vacunación';
      if (cause instanceof ApiError) {
        // Bajo el campo si el API señala uno solo; si señala varios (p. ej., un duplicado), solo como mensaje general.
        const fieldErrors = apiFieldErrors<VaccinationField>(cause.errors, FIELDS, message);
        setErrors(fieldErrors);
        setFormError(generalMessage(fieldErrors, message));
      } else {
        setFormError(message);
      }
      setSaving(false);
    }
  };

  return (
    <form className="vaccination-form" onSubmit={(event) => void handleSubmit(event)} noValidate aria-label="Registrar vacunación">
      <header className="vaccination-form__header">
        <div>
          <strong>Registrar vacunación</strong>
          <span>{patientName}</span>
        </div>
        <span className="vaccination-form__weight">Peso vigente: {formatWeight(weightKg)}</span>
      </header>

      <div className="vaccination-form__grid">
        <FormField id="vaccination-vaccine" label="Vacuna" required error={errors.vaccineId}>
          <select id="vaccination-vaccine" value={form.vaccineId} disabled={saving || vaccinesState !== 'ready'}
            aria-invalid={Boolean(errors.vaccineId)} onChange={(event) => update('vaccineId', event.target.value)}>
            <option value="">
              {vaccinesState === 'loading' ? 'Cargando vacunas...' : vaccinesState === 'error' ? 'No se pudieron cargar las vacunas' : 'Selecciona una vacuna'}
            </option>
            {vaccines.map((vaccine) => <option key={vaccine.id} value={vaccine.id}>{vaccine.name}</option>)}
          </select>
        </FormField>

        <FormField id="vaccination-laboratory" label="Laboratorio" required>
          <input id="vaccination-laboratory" value={laboratory} readOnly placeholder="Se completa con la vacuna" />
        </FormField>

        <p className="vaccination-form__pending" role="note">{VACCINE_SELECTOR_PENDING_NOTICE}</p>

        <FormField id="vaccination-application-date" label="Fecha de aplicación" required error={errors.applicationDate}>
          <input id="vaccination-application-date" value={form.applicationDate} inputMode="numeric" placeholder="DD-MM-AAAA"
            maxLength={10} disabled={saving} aria-invalid={Boolean(errors.applicationDate)}
            onChange={(event) => update('applicationDate', maskDate(event.target.value))} />
        </FormField>

        <FormField id="vaccination-lot" label="Lote" required error={errors.lot}>
          <input id="vaccination-lot" value={form.lot} maxLength={20} placeholder="Ej. A123" disabled={saving}
            aria-invalid={Boolean(errors.lot)} onChange={(event) => update('lot', event.target.value)} />
        </FormField>

        <FormField id="vaccination-dose" label="Dosis" required error={errors.dose}>
          <input id="vaccination-dose" value={form.dose} placeholder="Ej. 1 ml" disabled={saving}
            aria-invalid={Boolean(errors.dose)} onChange={(event) => { if (isDoseDraft(event.target.value)) update('dose', event.target.value); }} />
        </FormField>

        <FormField id="vaccination-next-dose" label="Próxima vacuna" optional error={errors.nextDoseDate}>
          <input id="vaccination-next-dose" value={form.nextDoseDate} inputMode="numeric" placeholder="DD-MM-AAAA"
            maxLength={10} disabled={saving} aria-invalid={Boolean(errors.nextDoseDate)}
            onChange={(event) => update('nextDoseDate', maskDate(event.target.value))} />
        </FormField>

        <FormField id="vaccination-observations" label="Observaciones" optional error={errors.observations} wide>
          <textarea id="vaccination-observations" value={form.observations} rows={2} maxLength={OBSERVATIONS_MAX}
            disabled={saving} aria-invalid={Boolean(errors.observations)}
            onChange={(event) => update('observations', event.target.value)} />
        </FormField>
      </div>

      {formError && <p className="field-error" role="alert">{formError}</p>}

      <div className="vaccination-form__actions">
        <button type="button" className="button button--ghost" onClick={onCancel} disabled={saving}>Cancelar</button>
        <button type="submit" className="button button--primary" disabled={saving}>{saving ? 'Guardando...' : 'Guardar'}</button>
      </div>
    </form>
  );
}

export function FormField({ id, label, required, optional, error, wide, children }: {
  id: string; label: string; required?: boolean; optional?: boolean; error?: string; wide?: boolean; children: ReactNode;
}) {
  return (
    <div className={`field${wide ? ' vaccination-form__wide' : ''}`}>
      <label htmlFor={id}>
        {label}{required && <b> *</b>}{optional && <small> (opcional)</small>}
      </label>
      {children}
      {error && <small className="field-error">{error}</small>}
    </div>
  );
}
