import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  CalendarIcon, GenderIcon, HeartIcon, PaletteIcon, PawIcon, RulerIcon, ScaleIcon, TagIcon,
} from '../../../common/components/icons';
import { apiFieldErrors, generalMessage } from '../../../common/validation/form-errors';
import { ApiError } from '../../../infrastructure/api/http-client';
import { maskBirthDate, sanitizeMeasureInput, toPatientEditInput, validatePatientChanges } from '../schemas/patient';
import type { PatientEditInput } from '../schemas/patient';
import { GENDER_LABELS, REPRODUCTIVE_STATUS_LABELS } from '../types';
import type { PatientChanges, PatientSearchItem, SpeciesOption } from '../types';
import { Field } from './patient-form';

type EditField = keyof PatientEditInput;
type EditErrors = Partial<Record<EditField, string>>;

interface PatientEditFormProps {
  patient: PatientSearchItem;
  species: SpeciesOption[];
  speciesLoading?: boolean;
  loadBreeds: (speciesId: string) => Promise<SpeciesOption[]>;
  // Recibe solo los campos modificados; debe rechazar con el error de la API para mostrarlo.
  onSubmit: (changes: PatientChanges) => Promise<void>;
  onCancel: () => void;
  isLoading?: boolean;
}

const FIELDS = new Set<string>(['name', 'speciesId', 'breedId', 'gender', 'birthDate', 'weightKg', 'heightCm', 'reproductiveStatus', 'color']);

// Agrega la opción actual si ya no está en la lista de activas (especie o raza inactivada después del registro).
const withCurrent = (options: SpeciesOption[], current: SpeciesOption) =>
  options.some((option) => option.id === current.id) ? options : [{ ...current, name: `${current.name} (inactiva)` }, ...options];

// Edición de los datos del paciente (HU-08): el código y el cliente se muestran en solo lectura.
export function PatientEditForm({
  patient, species, speciesLoading = false, loadBreeds, onSubmit, onCancel, isLoading = false,
}: PatientEditFormProps) {
  const [initial] = useState(() => toPatientEditInput(patient));
  const [form, setForm] = useState<PatientEditInput>(initial);
  const [breeds, setBreeds] = useState<SpeciesOption[]>([]);
  const [breedsLoading, setBreedsLoading] = useState(true);
  const [errors, setErrors] = useState<EditErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  // Especie de la última carga de razas, para ignorar respuestas que lleguen tarde.
  const latestSpecies = useRef('');

  const fetchBreeds = useCallback((speciesId: string) => {
    latestSpecies.current = speciesId;
    loadBreeds(speciesId)
      .then((found) => { if (latestSpecies.current === speciesId) setBreeds(found); })
      .catch(() => { if (latestSpecies.current === speciesId) setBreeds([]); })
      .finally(() => { if (latestSpecies.current === speciesId) setBreedsLoading(false); });
  }, [loadBreeds]);

  // Al abrir se cargan las razas de la especie actual (breedsLoading ya empieza en true).
  useEffect(() => {
    fetchBreeds(initial.speciesId);
  }, [fetchBreeds, initial.speciesId]);

  const update = (field: EditField, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  };

  const changeSpecies = (speciesId: string) => {
    setForm((current) => ({ ...current, speciesId, breedId: '' }));
    setErrors((current) => ({ ...current, speciesId: undefined, breedId: undefined }));
    setBreeds([]);
    latestSpecies.current = speciesId;
    setBreedsLoading(Boolean(speciesId));
    if (speciesId) fetchBreeds(speciesId);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const validation = validatePatientChanges(initial, form);
    if (!validation.valid) {
      setErrors(validation.errors);
      // Un error de un solo campo se muestra bajo ese campo, sin repetirlo como mensaje general.
      setFormError(generalMessage(validation.errors, validation.message));
      return;
    }

    setErrors({});
    setFormError(null);
    try {
      await onSubmit(validation.changes);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'No se pudo actualizar el paciente';
      if (cause instanceof ApiError) {
        // Bajo el campo si el API señala uno solo; si señala varios (p. ej., un duplicado), solo como mensaje general.
        const fieldErrors = apiFieldErrors<EditField>(cause.errors, FIELDS, message);
        setErrors(fieldErrors);
        setFormError(generalMessage(fieldErrors, message));
      } else {
        setFormError(message);
      }
    }
  };

  const speciesOptions = withCurrent(species, patient.species);
  const breedOptions = form.speciesId === patient.species.id ? withCurrent(breeds, patient.breed) : breeds;
  const busy = isLoading;

  return (
    <form className="patient-form" onSubmit={handleSubmit} noValidate>
      <dl className="patient-detail__grid patient-edit__readonly">
        <div><dt>Código</dt><dd>{patient.code}</dd></div>
        <div><dt>Cliente</dt><dd>{patient.client.firstName} {patient.client.lastName} · {patient.client.identification}</dd></div>
      </dl>

      <section className="patient-form__section">
        <div className="patient-form__grid">
          <Field id="edit-patient-name" label="Nombre" required error={errors.name} icon={<PawIcon size={16} />}>
            <input id="edit-patient-name" value={form.name} maxLength={100} disabled={busy}
              aria-invalid={Boolean(errors.name)} onChange={(event) => update('name', event.target.value)} />
          </Field>

          <Field id="edit-patient-species" label="Especie" required error={errors.speciesId} icon={<PawIcon size={16} />}>
            <select id="edit-patient-species" value={form.speciesId} disabled={busy || speciesLoading}
              aria-invalid={Boolean(errors.speciesId)} onChange={(event) => changeSpecies(event.target.value)}>
              <option value="">{speciesLoading ? 'Cargando especies...' : 'Selecciona una especie'}</option>
              {speciesOptions.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
            </select>
          </Field>

          <Field id="edit-patient-breed" label="Raza" required error={errors.breedId} icon={<TagIcon size={16} />}>
            <select id="edit-patient-breed" value={form.breedId} disabled={busy || !form.speciesId || breedsLoading}
              aria-invalid={Boolean(errors.breedId)} onChange={(event) => update('breedId', event.target.value)}>
              <option value="">{breedsLoading ? 'Cargando razas...' : 'Selecciona una raza'}</option>
              {breedOptions.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
            </select>
          </Field>

          <Field id="edit-patient-gender" label="Sexo" required error={errors.gender} icon={<GenderIcon size={16} />}>
            <select id="edit-patient-gender" value={form.gender} disabled={busy} aria-invalid={Boolean(errors.gender)}
              onChange={(event) => update('gender', event.target.value)}>
              {Object.entries(GENDER_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </Field>

          <Field id="edit-patient-birth-date" label="Fecha de nacimiento" required error={errors.birthDate}
            icon={<CalendarIcon size={16} />}>
            <input id="edit-patient-birth-date" value={form.birthDate} inputMode="numeric" placeholder="DD-MM-YYYY" maxLength={10}
              disabled={busy} aria-invalid={Boolean(errors.birthDate)}
              onChange={(event) => update('birthDate', maskBirthDate(event.target.value))} />
          </Field>

          <Field id="edit-patient-reproductive-status" label="Estado reproductivo" required error={errors.reproductiveStatus}
            icon={<HeartIcon size={16} />}>
            <select id="edit-patient-reproductive-status" value={form.reproductiveStatus} disabled={busy}
              aria-invalid={Boolean(errors.reproductiveStatus)}
              onChange={(event) => update('reproductiveStatus', event.target.value)}>
              {Object.entries(REPRODUCTIVE_STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </Field>

          <Field id="edit-patient-weight" label="Peso (kg)" required error={errors.weightKg} icon={<ScaleIcon size={16} />}>
            <input id="edit-patient-weight" value={form.weightKg} inputMode="decimal" disabled={busy}
              aria-invalid={Boolean(errors.weightKg)} onChange={(event) => update('weightKg', sanitizeMeasureInput(event.target.value))} />
          </Field>

          <Field id="edit-patient-height" label="Talla (cm)" required error={errors.heightCm} icon={<RulerIcon size={16} />}>
            <input id="edit-patient-height" value={form.heightCm} inputMode="decimal" disabled={busy}
              aria-invalid={Boolean(errors.heightCm)} onChange={(event) => update('heightCm', sanitizeMeasureInput(event.target.value))} />
          </Field>

          <Field id="edit-patient-color" label="Color" optional error={errors.color} icon={<PaletteIcon size={16} />}>
            <input id="edit-patient-color" value={form.color} maxLength={50} disabled={busy}
              onChange={(event) => update('color', event.target.value)} />
          </Field>
        </div>
      </section>

      {formError && <p className="field-error patient-form__error" role="alert">{formError}</p>}

      <div className="patient-form__actions">
        <button type="button" className="button button--ghost" onClick={onCancel} disabled={busy}>Cancelar</button>
        <button type="submit" className="button button--primary" disabled={busy}>
          {busy ? 'Guardando...' : 'Guardar'}
        </button>
      </div>
    </form>
  );
}
