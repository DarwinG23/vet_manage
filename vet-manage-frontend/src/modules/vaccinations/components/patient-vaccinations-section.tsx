import { useEffect, useState } from 'react';
import { useToast } from '../../../common/components/toast-context';
import { useAuth } from '../../auth/auth-context';
import { sortVaccinations, VACCINATION_MESSAGES } from '../schemas/vaccination';
import { vaccinationsApi } from '../services/vaccinations-api';
import type { RegisterVaccinationDraft, UpdateVaccinationDraft, Vaccination, VaccinationChange } from '../types';
import { VaccinationEditForm } from './vaccination-edit-form';
import { VaccinationForm } from './vaccination-form';
import { VaccinationHistory } from './vaccination-history';
import { VaccinationDetail } from './vaccination-detail';
import './vaccinations.css';

type Props = {
  patient: {
    id: string;
    name: string;
    status: 'ACTIVE' | 'INACTIVE' | 'DEACTIVATED';
    birthDate: string;
    weightKg: number;
  };
};

function EditIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
    </svg>
  );
}

// Sección «Vacunaciones» de la ficha del paciente (HU-21).
export function PatientVaccinationsSection({ patient }: Props) {
  const { hasPermission } = useAuth();
  const { showToast } = useToast();
  const canRead = hasPermission('vaccinations:read');
  const canCreate = hasPermission('vaccinations:create') && patient.status === 'ACTIVE';
  const canUpdate = hasPermission('vaccinations:update') && patient.status === 'ACTIVE';
  const [vaccinations, setVaccinations] = useState<Vaccination[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [changes, setChanges] = useState<VaccinationChange[]>([]);
  const [historyState, setHistoryState] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    if (!canRead) return;
    let active = true;
    vaccinationsApi
      .listByPatient(patient.id)
      .then((found) => {
        if (!active) return;
        setVaccinations(sortVaccinations(found));
        setState('ready');
      })
      .catch(() => { if (active) setState('error'); });
    return () => { active = false; };
  }, [canRead, patient.id]);

  if (!canRead) return null;

  const register = async (draft: RegisterVaccinationDraft) => {
    const created = await vaccinationsApi.register(patient.id, draft);
    setVaccinations((current) => sortVaccinations([created, ...current]));
    setFormOpen(false);
    showToast(VACCINATION_MESSAGES.registered, 'success');
  };

  const loadHistory = async (vaccinationId: string) => {
    setHistoryState('loading');
    try {
      setChanges(await vaccinationsApi.listChanges(patient.id, vaccinationId));
      setHistoryState('ready');
    } catch {
      setHistoryState('error');
    }
  };

  const openCreate = () => {
    setDetailId(null);
    setHistoryId(null);
    setChanges([]);
    setFormOpen(true);
  };

  const openDetails = (vaccination: Vaccination) => {
    setFormOpen(false);
    setEditingId(null);
    setDetailId(vaccination.id);
    setHistoryId(vaccination.id);
    setChanges([]);
    void loadHistory(vaccination.id);
  };

  const openEdit = (vaccination: Vaccination) => {
    if (vaccination.status === 'VOIDED') {
      showToast(VACCINATION_MESSAGES.voided, 'error');
      return;
    }
    setFormOpen(false);
    setDetailId(null);
    setEditingId(vaccination.id);
    setHistoryId(vaccination.id);
    void loadHistory(vaccination.id);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setHistoryId(null);
    setDetailId(null);
    setChanges([]);
  };

  const saveEdit = async (draft: UpdateVaccinationDraft) => {
    if (!editingId) return;
    const updated = await vaccinationsApi.update(patient.id, editingId, draft);
    setVaccinations((current) => sortVaccinations(current.map((item) => (item.id === updated.id ? updated : item))));
    setEditingId(null);
    setDetailId(updated.id);
    showToast(VACCINATION_MESSAGES.updated, 'success');
    await loadHistory(updated.id);
  };

  const editing = vaccinations.find((item) => item.id === editingId) ?? null;
  const detail = vaccinations.find((item) => item.id === detailId) ?? null;

  return (
    <section className="patient-vaccinations" aria-labelledby="patient-vaccinations-title">
      <header className="patient-vaccinations__header">
        <h4 id="patient-vaccinations-title">Vacunaciones</h4>
        {canCreate && !formOpen && !editingId && (
          <button type="button" className="button button--secondary button--small" onClick={openCreate}>
            Registrar vacunación
          </button>
        )}
      </header>

      {formOpen && (
        <VaccinationForm
          patientId={patient.id}
          patientName={patient.name}
          birthDate={patient.birthDate}
          weightKg={patient.weightKg}
          onSubmit={register}
          onCancel={() => setFormOpen(false)}
        />
      )}

      {editing && (
        <VaccinationEditForm
          key={editing.id}
          patientId={patient.id}
          patientName={patient.name}
          birthDate={patient.birthDate}
          weightKg={patient.weightKg}
          vaccination={editing}
          onSubmit={saveEdit}
          onCancel={cancelEdit}
        />
      )}

      {historyId && !detailId && <VaccinationHistory changes={changes} state={historyState} />}

      {state === 'loading' && <p className="patient-vaccinations__empty">Cargando vacunaciones…</p>}
      {state === 'error' && <p className="field-error" role="alert">No se pudieron cargar las vacunaciones</p>}
      {state === 'ready' && vaccinations.length === 0 && (
        <p className="patient-vaccinations__empty">El paciente no tiene vacunaciones registradas</p>
      )}
      {state === 'ready' && vaccinations.length > 0 && (
        <div className="product-table-wrap">
          <table className="product-table patient-vaccinations__table" aria-label="Vacunaciones del paciente">
            <thead>
              <tr>
                <th>Aplicación</th>
                <th>Vacuna</th>
                <th>Dosis</th>
                <th>Próxima</th>
                <th>Estado</th>
                <th>Detalle</th>
                {canUpdate && <th>Acciones</th>}
              </tr>
            </thead>
            <tbody>
              {vaccinations.map((item) => (
                <tr key={item.id}>
                  <td>{item.applicationDate}</td>
                  <td>{item.vaccineName}</td>
                  <td>{item.dose}</td>
                  <td>{item.nextDoseDate ?? '—'}</td>
                  <td>{item.status === 'VOIDED' ? 'Anulada' : 'Vigente'}</td>
                  <td>
                    <button type="button" className="button button--ghost button--small" onClick={() => openDetails(item)}>
                      Ver detalle
                    </button>
                  </td>
                  {canUpdate && (
                    <td className="patient-vaccinations__actions">
                      {item.status !== 'VOIDED' && (
                        <button
                          type="button"
                          className="vaccination-icon-btn vaccination-icon-btn--edit"
                          aria-label={`Editar vacunación ${item.vaccineName}`}
                          title="Editar vacunación"
                          onClick={() => openEdit(item)}
                        >
                          <EditIcon />
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {detail && (
        <VaccinationDetail
          vaccination={detail}
          changes={changes}
          historyState={historyState}
          onClose={() => {
            setDetailId(null);
            setHistoryId(null);
            setChanges([]);
          }}
        />
      )}
    </section>
  );
}
