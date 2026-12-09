import { useEffect, useState, type FormEvent } from 'react';
import { PawIcon } from '../../../common/components/icons';
import { useToast } from '../../../common/components/toast-context';
import { ApiError } from '../../../infrastructure/api/http-client';
import { clinicalHistoryApi } from '../services/clinical-history.service';
import type { ClinicalHistoryView, PatientSearchItem } from '../types';
import { GENDER_LABELS, REPRODUCTIVE_STATUS_LABELS } from '../types';

type Props = { patient: PatientSearchItem; canCreate: boolean; onClose: () => void };
const MIN = 10;
const MAX = 150;
const FORBIDDEN_SYMBOLS = /["'()#\-<>`]/;
const LETTERS = /\p{L}/u;

const fieldError = (value: string) => {
  const normalized = value.trim();
  if (normalized.length === 0) return 'Por favor, complete todos los campos obligatorios';
  if (normalized.length < MIN || normalized.length > MAX) return 'El campo debe tener entre 10 y 150 caracteres';
  if (FORBIDDEN_SYMBOLS.test(normalized)) return 'El antecedente debe contener al menos 10 - 150 caracteres y texto descriptivo válido';
  if (!LETTERS.test(normalized)) return 'El antecedente debe contener al menos 10 caracteres y texto descriptivo válido';
  return null;
};

const formatDateTime = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const statusLabels = { ACTIVE: 'Activo', INACTIVE: 'Inactivo', DEACTIVATED: 'De baja' } as const;

export function ClinicalHistoryModal({ patient, canCreate, onClose }: Props) {
  const { showToast } = useToast();
  const [view, setView] = useState<ClinicalHistoryView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [showCorrectionForm, setShowCorrectionForm] = useState(false);
  const [antecedents, setAntecedents] = useState('');
  const [currentStatus, setCurrentStatus] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');
  const [correctionAntecedents, setCorrectionAntecedents] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ antecedents?: string; currentStatus?: string; reason?: string; correctionAntecedents?: string }>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    clinicalHistoryApi.getByPatient(patient.id)
      .then((data) => { if (!cancelled) { setView(data); setError(null); } })
      .catch((cause: unknown) => { if (!cancelled) setError(cause instanceof Error ? cause.message : 'No se pudo cargar la historia clínica.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [patient.id]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const errors = { antecedents: fieldError(antecedents) ?? undefined, currentStatus: fieldError(currentStatus) ?? undefined };
    setFieldErrors(errors);
    if (errors.antecedents || errors.currentStatus) return;
    setSaving(true);
    try {
      const created = await clinicalHistoryApi.register(patient.id, {
        antecedents: antecedents.trim(),
        currentStatus: currentStatus.trim(),
      });
      setView({ clinicalHistory: created, canRegister: false, canCorrect: patient.status === 'ACTIVE' });
      setShowForm(false);
      showToast('Historia clínica registrada exitosamente', 'success');
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : 'No se pudo registrar la historia clínica.';
      showToast(message, 'error');
      if (cause instanceof ApiError) {
        const fe: typeof fieldErrors = {};
        if (cause.errors.includes('antecedents')) fe.antecedents = message;
        if (cause.errors.includes('currentStatus')) fe.currentStatus = message;
        setFieldErrors(fe);
      }
    } finally {
      setSaving(false);
    }
  };

  const submitCorrection = async (event: FormEvent) => {
    event.preventDefault();
    const errors = { reason: fieldError(correctionReason) ?? undefined, correctionAntecedents: fieldError(correctionAntecedents) ?? undefined };
    setFieldErrors((current) => ({ ...current, ...errors }));
    if (errors.reason || errors.correctionAntecedents) return;
    setSaving(true);
    try {
      const updated = await clinicalHistoryApi.correct(patient.id, {
        reason: correctionReason.trim(),
        antecedents: correctionAntecedents.trim(),
      });
      setView({ clinicalHistory: updated, canRegister: false, canCorrect: patient.status === 'ACTIVE' });
      setShowCorrectionForm(false);
      setCorrectionReason('');
      setCorrectionAntecedents('');
      showToast('Corrección de antecedentes registrada exitosamente', 'success');
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : 'No se pudo registrar la corrección.';
      showToast(message, 'error');
      if (cause instanceof ApiError) {
        const fe: typeof fieldErrors = {};
        if (cause.errors.includes('reason')) fe.reason = message;
        if (cause.errors.includes('antecedents')) fe.correctionAntecedents = message;
        setFieldErrors((current) => ({ ...current, ...fe }));
      }
    } finally {
      setSaving(false);
    }
  };

  const history = view?.clinicalHistory;
  const canRegister = canCreate && patient.status === 'ACTIVE' && view?.canRegister;
  const canCorrect = canCreate && patient.status === 'ACTIVE' && view?.canCorrect;

  return (
    <div className="modal-overlay" role="presentation" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-card patient-detail" role="dialog" aria-modal="true" aria-labelledby="clinical-history-title" style={{ maxWidth: 920 }}>
        <div className="modal-card__heading">
          <div className="patient-modal__title">
            <span className="patient-modal__icon"><PawIcon size={20} /></span>
            <div>
              <h3 id="clinical-history-title">Historial Clínico - {patient.name}</h3>
              <p>{patient.code} · {patient.client.firstName} {patient.client.lastName}</p>
            </div>
          </div>
          <button type="button" className="modal-card__close" aria-label="Cerrar historial clínico" onClick={onClose}>×</button>
        </div>

        <div className="modal-card__body" style={{ display: 'grid', gap: 20 }}>
          <dl className="patient-detail__grid">
            <div><dt>Nombre</dt><dd>{patient.name}</dd></div>
            <div><dt>Código</dt><dd>{patient.code}</dd></div>
            <div><dt>Especie</dt><dd>{patient.species.name}</dd></div>
            <div><dt>Raza</dt><dd>{patient.breed.name}</dd></div>
            <div><dt>Cliente</dt><dd>{patient.client.firstName} {patient.client.lastName}</dd></div>
            <div><dt>Cédula</dt><dd>{patient.client.identification}</dd></div>
            <div><dt>Estado</dt><dd>{statusLabels[patient.status]}</dd></div>
            <div><dt>Sexo</dt><dd>{GENDER_LABELS[patient.gender]}</dd></div>
            <div><dt>Nacimiento</dt><dd>{patient.birthDate}</dd></div>
            <div><dt>Peso (kg)</dt><dd>{patient.weightKg}</dd></div>
            <div><dt>Talla (cm)</dt><dd>{patient.heightCm}</dd></div>
            <div><dt>Estado reproductivo</dt><dd>{REPRODUCTIVE_STATUS_LABELS[patient.reproductiveStatus]}</dd></div>
          </dl>

          <section style={{ borderTop: '1px solid #e5e7eb', paddingTop: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', marginBottom: 12 }}>
              <div>
                <h4 style={{ margin: 0 }}>Historia clínica</h4>
                <p style={{ margin: '4px 0 0', color: '#6b7280' }}>Registra y consulta los antecedentes clínicos del paciente.</p>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                {canRegister && !showForm && (
                  <button type="button" className="button button--primary" onClick={() => setShowForm(true)}>Registrar historia clínica</button>
                )}
                {canCorrect && !showCorrectionForm && (
                  <button type="button" className="button button--ghost" onClick={() => setShowCorrectionForm(true)}>Corregir antecedentes</button>
                )}
              </div>
            </div>

            {loading && <p>Cargando historia clínica...</p>}
            {error && <p className="field-error" role="alert">{error}</p>}

            {!loading && !error && history && (
              <div style={{ display: 'grid', gap: 16 }}>
                <div className="patient-detail__grid">
                  <div><dt>N° Historia clínica</dt><dd>{history.historyNumber}</dd></div>
                  <div><dt>Fecha/Hora registro</dt><dd>{formatDateTime(history.createdAt)}</dd></div>
                  <div><dt>Usuario registro</dt><dd>{history.createdByName}</dd></div>
                  <div style={{ gridColumn: '1 / -1' }}><dt>Antecedentes (original)</dt><dd>{history.antecedents}</dd></div>
                  <div style={{ gridColumn: '1 / -1' }}><dt>Estado actual</dt><dd>{history.currentStatus}</dd></div>
                </div>
                {history.corrections.length > 0 && (
                  <div style={{ display: 'grid', gap: 10 }}>
                    <h5 style={{ margin: 0 }}>Correcciones registradas</h5>
                    {history.corrections.map((correction, index) => (
                      <div key={correction.id} className="patient-detail__grid" style={{ border: '1px solid #e5e7eb', borderRadius: 8, padding: 12 }}>
                        <div><dt>Corrección</dt><dd>#{index + 1}</dd></div>
                        <div><dt>Fecha/Hora</dt><dd>{formatDateTime(correction.createdAt)}</dd></div>
                        <div><dt>Usuario corrige</dt><dd>{correction.createdByName}</dd></div>
                        <div style={{ gridColumn: '1 / -1' }}><dt>Razón</dt><dd>{correction.reason}</dd></div>
                        <div style={{ gridColumn: '1 / -1' }}><dt>Antecedente corregido</dt><dd>{correction.antecedents}</dd></div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {!loading && !error && !history && !showForm && (
              <p style={{ color: '#6b7280' }}>
                {patient.status === 'DEACTIVATED'
                  ? 'El paciente está dado de baja. El historial clínico se conserva en modo solo lectura.'
                  : patient.status !== 'ACTIVE'
                    ? 'Solo se puede registrar historia clínica para pacientes activos.'
                    : canCreate ? 'Este paciente no tiene historia clínica registrada.' : 'Este paciente no tiene historia clínica registrada.'}
              </p>
            )}

            {showForm && (
              <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 12 }}>
                <label className="field">
                  <span>Antecedentes *</span>
                  <textarea value={antecedents} maxLength={MAX} rows={4} onChange={(e) => setAntecedents(e.target.value)} aria-invalid={Boolean(fieldErrors.antecedents)} />
                  <small>{antecedents.trim().length}/{MAX}</small>
                  {fieldErrors.antecedents && <small className="field-error">{fieldErrors.antecedents}</small>}
                </label>
                <label className="field">
                  <span>Estado actual *</span>
                  <textarea value={currentStatus} maxLength={MAX} rows={4} onChange={(e) => setCurrentStatus(e.target.value)} aria-invalid={Boolean(fieldErrors.currentStatus)} />
                  <small>{currentStatus.trim().length}/{MAX}</small>
                  {fieldErrors.currentStatus && <small className="field-error">{fieldErrors.currentStatus}</small>}
                </label>
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                  <button type="button" className="button button--ghost" onClick={() => setShowForm(false)} disabled={saving}>Cancelar</button>
                  <button type="submit" className="button button--primary" disabled={saving}>{saving ? 'Guardando...' : 'Guardar historia clínica'}</button>
                </div>
              </form>
            )}

            {showCorrectionForm && history && (
              <form onSubmit={submitCorrection} noValidate style={{ display: 'grid', gap: 12 }}>
                <label className="field">
                  <span>Razón de la corrección *</span>
                  <textarea value={correctionReason} maxLength={MAX} rows={3} onChange={(e) => setCorrectionReason(e.target.value)} aria-invalid={Boolean(fieldErrors.reason)} />
                  <small>{correctionReason.trim().length}/{MAX}</small>
                  {fieldErrors.reason && <small className="field-error">{fieldErrors.reason}</small>}
                </label>
                <label className="field">
                  <span>Antecedente corregido *</span>
                  <textarea value={correctionAntecedents} maxLength={MAX} rows={4} onChange={(e) => setCorrectionAntecedents(e.target.value)} aria-invalid={Boolean(fieldErrors.correctionAntecedents)} />
                  <small>{correctionAntecedents.trim().length}/{MAX}</small>
                  {fieldErrors.correctionAntecedents && <small className="field-error">{fieldErrors.correctionAntecedents}</small>}
                </label>
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                  <button type="button" className="button button--ghost" onClick={() => setShowCorrectionForm(false)} disabled={saving}>Cancelar</button>
                  <button type="submit" className="button button--primary" disabled={saving}>{saving ? 'Guardando...' : 'Guardar corrección'}</button>
                </div>
              </form>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
