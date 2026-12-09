import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { PawIcon, PlusIcon, SearchIcon } from '../../../common/components/icons';
import { useToast } from '../../../common/components/toast-context';
import { useAuth } from '../../auth/auth-context';
import { PatientEditForm } from '../components/patient-edit-form';
import { ClinicalHistoryModal } from '../components/clinical-history-modal';
import { PatientVaccinationsSection } from '../../vaccinations/components/patient-vaccinations-section';
import { PatientForm } from '../components/patient-form';
import { PATIENT_EDIT_MESSAGES } from '../schemas/patient';
import {
  EMPTY_RESULT_MESSAGE,
  usePatientQuery,
} from '../hooks/use-patient-query';
import { breedApi } from '../services/breed.service';
import { patientApi } from '../services/patient.service';
import { speciesApi } from '../services/species.service';
import {
  GENDER_LABELS,
  REPRODUCTIVE_STATUS_LABELS,
  type PatientChanges,
  type PatientSearchItem,
  type PatientStatus,
  type RegisterPatientDraft,
  type SpeciesOption,
} from '../types';
import './patients.css';

function EditPatientIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}


function DeactivatePatientIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" /><line x1="8" y1="12" x2="16" y2="12" />
    </svg>
  );
}

function ActivatePatientIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" />
      <polyline points="16 11 18 13 22 9" />
    </svg>
  );
}

const DEACTIVATION_REASON_MAX = 500;

const statusLabels: Record<PatientStatus, string> = {
  ACTIVE: 'Activo',
  INACTIVE: 'Inactivo',
  DEACTIVATED: 'De baja',
};

const statusClasses: Record<PatientStatus, string> = {
  ACTIVE: 'active',
  INACTIVE: 'inactive',
  DEACTIVATED: 'deactivated',
};

export function PatientsPage() {
  const { hasPermission } = useAuth();
  const { showToast, confirm } = useToast();
  const canCreate = hasPermission('pets:create');
  const canDeactivate = hasPermission('pets:deactivate');
  const canInactivate = hasPermission('pets:inactivate');
  const canCreateClinicalHistory = hasPermission('medical-history:create');
  const canReadClinicalHistory = hasPermission('medical-history:read');
  const {
    search,
    setSearch,
    result,
    loading,
    error,
    validationError,
    setValidationError,
    runSearch,
    clearSearch,
    goToPage,
    replaceItem,
    totalPages,
  } = usePatientQuery();
  const [selectedPatient, setSelectedPatient] = useState<PatientSearchItem | null>(null);
  const [clinicalPatient, setClinicalPatient] = useState<PatientSearchItem | null>(null);
  const [deactivatingPatient, setDeactivatingPatient] = useState<PatientSearchItem | null>(null);
  const [deactivationReason, setDeactivationReason] = useState('');
  const [deactivationError, setDeactivationError] = useState<string | null>(null);
  const [deactivating, setDeactivating] = useState(false);
  const [isModalOpen, setModalOpen] = useState(false);
  // Paciente en edición (HU-08); mientras se edita, la ficha se cierra.
  const [editingPatient, setEditingPatient] = useState<PatientSearchItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [activating, setActivating] = useState(false);
  const [inactivatingPatient, setInactivatingPatient] = useState<PatientSearchItem | null>(null);
  const [inactivating, setInactivating] = useState(false);
  const [species, setSpecies] = useState<SpeciesOption[]>([]);
  const [speciesLoading, setSpeciesLoading] = useState(false);
  // Cambia la key del formulario para empezar vacío cada vez que se abre el modal.
  const [formKey, setFormKey] = useState(0);

  const loadSpecies = useCallback(async () => {
    setSpeciesLoading(true);
    try {
      setSpecies(await speciesApi.listActiveSpecies());
    } catch (cause) {
      setSpecies([]);
      showToast(cause instanceof Error ? cause.message : 'No se pudieron cargar las especies', 'error');
    } finally {
      setSpeciesLoading(false);
    }
  }, [showToast]);

  const loadBreeds = useCallback((speciesId: string) => breedApi.listActiveBreeds(speciesId), []);
  const searchClients = useCallback((term: string) => patientApi.searchActiveClients(term), []);

  const openModal = () => {
    setFormKey((key) => key + 1);
    setModalOpen(true);
    void loadSpecies();
  };

  const closeModal = useCallback(() => {
    if (!saving) setModalOpen(false);
  }, [saving]);

  // Escape cierra el modal, salvo mientras se guarda.
  useEffect(() => {
    if (!isModalOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') closeModal(); };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isModalOpen, closeModal]);

  const closeDeactivation = useCallback(() => {
    if (deactivating) return;
    setDeactivatingPatient(null);
    setDeactivationReason('');
    setDeactivationError(null);
  }, [deactivating]);

  useEffect(() => {
    if (!deactivatingPatient) return;
    const handleKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') closeDeactivation(); };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [deactivatingPatient, closeDeactivation]);

  const confirmDeactivation = async () => {
    if (!deactivatingPatient) return;
    const reason = deactivationReason.trim();
    if (!reason) { setDeactivationError('Ingrese el motivo de la baja'); return; }
    setDeactivating(true);
    setDeactivationError(null);
    try {
      const deactivated = await patientApi.deactivatePatient(deactivatingPatient.id, reason);
      const updated = { ...deactivatingPatient, ...deactivated };
      replaceItem(updated);
      setSelectedPatient((current) => (current?.id === deactivated.id ? { ...current, ...deactivated } : current));
      setClinicalPatient((current) => (current?.id === deactivated.id ? { ...current, ...deactivated } : current));
      showToast('Paciente dado de baja exitosamente', 'success');
      setDeactivatingPatient(null);
      setDeactivationReason('');
    } catch (cause) {
      setDeactivationError(cause instanceof Error ? cause.message : 'No se pudo dar de baja el paciente');
    } finally {
      setDeactivating(false);
    }
  };

  const handleRegister = async (draft: RegisterPatientDraft) => {
    setSaving(true);
    try {
      await patientApi.registerPatient(draft);
      showToast('Paciente registrado exitosamente', 'success');
      setModalOpen(false);
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : 'Error al registrar el paciente', 'error');
      throw cause;
    } finally {
      setSaving(false);
    }
  };

  // DEF-S3-35 y DEF-S3-36: solo se activa si el cliente está activo.
  const canActivate = (patient: PatientSearchItem) =>
    hasPermission('pets:activate') && patient.status === 'INACTIVE' && patient.client.status === 'ACTIVE';
  // Aviso en la ficha cuando el paciente no se puede activar por el estado de su cliente.
  const activationBlockedReason = (patient: PatientSearchItem) => {
    if (!hasPermission('pets:activate') || patient.status !== 'INACTIVE') return null;
    if (patient.client.status === 'DEACTIVATED') return 'El cliente está dado de baja: este paciente no se puede activar.';
    if (patient.client.status === 'INACTIVE') return 'Active primero al cliente para poder activar a este paciente.';
    return null;
  };

  // HU-11: confirma la transición Inactivo → Activo y actualiza la fila (y la ficha, si está abierta) sin recargar.
  // Se usa desde la ficha y desde la columna «Acciones» de la lista (DEF-S3-38).
  const handleActivate = async (patient: PatientSearchItem) => {
    const accepted = await confirm(
      `¿Confirmas que deseas activar al paciente "${patient.name}"? Su estado pasará de Inactivo a Activo.`,
      'Sí, activar',
      'success',
    );
    if (!accepted) return;

    setActivating(true);
    try {
      await patientApi.activatePatient(patient.id);
      const activated = { ...patient, status: 'ACTIVE' as const };
      replaceItem(activated);
      setSelectedPatient((current) => (current?.id === patient.id ? activated : current));
      showToast('Paciente activado exitosamente', 'success');
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : 'No se pudo activar el paciente', 'error');
    } finally {
      setActivating(false);
    }
  };

  // DEF-S3-23: un paciente de un cliente dado de baja queda en solo lectura.
  const canEdit = (patient: PatientSearchItem) =>
    hasPermission('pets:update') && patient.status !== 'DEACTIVATED' && patient.client.status !== 'DEACTIVATED';

  const openEdit = (patient: PatientSearchItem) => {
    setSelectedPatient(null);
    setEditingPatient(patient);
    void loadSpecies();
  };

  const closeEdit = useCallback(() => {
    if (saving) return;
    setSelectedPatient(editingPatient);
    setEditingPatient(null);
  }, [saving, editingPatient]);

  useEffect(() => {
    if (!editingPatient) return;
    const handleKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') closeEdit(); };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [editingPatient, closeEdit]);

  // Los errores de la API se propagan para que el formulario los muestre y siga abierto.
  const handleUpdate = async (changes: PatientChanges) => {
    if (!editingPatient) return;
    if (Object.keys(changes).length === 0) {
      showToast(PATIENT_EDIT_MESSAGES.noChanges, 'info');
      closeEdit();
      return;
    }
    setSaving(true);
    try {
      const updated = await patientApi.updatePatient(editingPatient.id, changes);
      replaceItem(updated);
      showToast('Datos del paciente actualizados exitosamente', 'success');
      setEditingPatient(null);
      setSelectedPatient(updated);
    } finally {
      setSaving(false);
    }
  };

  const confirmInactivate = async () => {
    if (!inactivatingPatient) return;
    setInactivating(true);
    try {
      await patientApi.inactivatePatient(inactivatingPatient.id);
      const inactivated = { ...inactivatingPatient, status: 'INACTIVE' as const };
      replaceItem(inactivated);
      setSelectedPatient((current) => (current?.id === inactivated.id ? inactivated : current));
      setClinicalPatient((current) => (current?.id === inactivated.id ? inactivated : current));
      showToast('Paciente inactivado exitosamente', 'success');
      setInactivatingPatient(null);
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : 'No se pudo inactivar el paciente', 'error');
    } finally {
      setInactivating(false);
    }
  };

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    runSearch();
  };

  return (
    <section className="patients-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">Pacientes</span>
          <h2>Pacientes</h2>
          <p>Consulte los pacientes registrados y seleccione uno para ver su ficha.</p>
        </div>
        {canCreate && (
          <button type="button" className="button button--primary" onClick={openModal}>
            <PlusIcon size={16} />
            Nuevo paciente
          </button>
        )}
      </div>

      <form className="patients-filters" onSubmit={submitSearch}>
        <label className="search-field patients-filter">
          <SearchIcon size={15} />
          <input
            aria-label="Buscar pacientes"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              if (validationError) setValidationError(null);
            }}
            placeholder="Nombre, código, cédula o cliente"
          />
        </label>
        <div className="patients-filter-actions">
          <button className="button button--secondary patients-search-button" type="submit">Buscar</button>
          <button className="button button--ghost" type="button" onClick={clearSearch}>Limpiar búsqueda</button>
        </div>
      </form>

      {validationError && <div className="inline-notice inline-notice--error" role="alert">{validationError}</div>}

      <div className="catalog-card">
        {loading ? (
          <div className="empty-state">Cargando pacientes…</div>
        ) : error ? (
          <div className="inline-notice inline-notice--error" role="alert">{error}</div>
        ) : result.items.length === 0 ? (
          <div className="empty-state patients-empty-state">
            <strong>{EMPTY_RESULT_MESSAGE}</strong>
          </div>
        ) : (
          <div className="product-table-wrap">
            <table className="product-table patients-table" aria-label="Pacientes">
              <thead>
                <tr>
                  <th>Código</th>
                  <th>Nombre</th>
                  <th>Especie</th>
                  <th>Cliente</th>
                  <th>Estado</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {result.items.map((patient) => (
                  <tr
                    key={patient.id}
                    onClick={() => setSelectedPatient(patient)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        setSelectedPatient(patient);
                      }
                    }}
                    tabIndex={0}
                  >
                    <td><span className="code-pill">{patient.code}</span></td>
                    <td>
                      <button
                        type="button"
                        className="patients-row-button"
                        onClick={(event) => {
                          event.stopPropagation();
                          setSelectedPatient(patient);
                        }}
                      >
                        {patient.name}
                      </button>
                    </td>
                    <td>{patient.species.name} · {patient.breed.name}</td>
                    <td>{patient.client.firstName} {patient.client.lastName}</td>
                    <td>
                      <span className={`status-badge status-badge--${statusClasses[patient.status]}`}>
                        {statusLabels[patient.status]}
                      </span>
                    </td>
                    <td>
                      <div className="patients-actions">
                        {canReadClinicalHistory && (
                          <button
                            type="button"
                            className="button button--ghost patients-action-button"
                            onClick={(e) => { e.stopPropagation(); setClinicalPatient(patient); }}
                            title="Consultar historia clínica"
                          >
                            Historial Clínico
                          </button>
                        )}
                        {/* DEF-S3-38: «Activar» también en la lista para los pacientes inactivos que se pueden activar. */}
                        {canActivate(patient) && (
                          <button
                            type="button"
                            className="button button--ghost patients-action-button"
                            disabled={activating}
                            aria-label={`Activar a ${patient.name}`}
                            onClick={(e) => { e.stopPropagation(); void handleActivate(patient); }}
                          >
                            Activar
                          </button>
                        )}
                        {patient.status === 'ACTIVE' && canInactivate && (
                          <button
                            type="button"
                            className="button button--ghost patients-action-button"
                            disabled={inactivating}
                            aria-label={`Inactivar a ${patient.name}`}
                            onClick={(e) => { e.stopPropagation(); setInactivatingPatient(patient); }}
                          >
                            Inactivar
                          </button>
                        )}
                        {!canReadClinicalHistory && !canActivate(patient) && !(patient.status === 'ACTIVE' && canInactivate) && (
                          <span style={{ color: '#9ca3af' }}>—</span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="patients-pagination">
        <span>{result.total} pacientes</span>
        <div className="patients-pagination__controls">
          <button
            className="button button--ghost button--small"
            type="button"
            disabled={loading || result.page <= 1}
            onClick={() => goToPage(result.page - 1)}
          >
            Anterior
          </button>
          <span>Página {result.page} de {totalPages}</span>
          <button
            className="button button--ghost button--small"
            type="button"
            disabled={loading || result.page >= totalPages}
            onClick={() => goToPage(result.page + 1)}
          >
            Siguiente
          </button>
        </div>
      </div>

      {clinicalPatient && canReadClinicalHistory && (
        <ClinicalHistoryModal
          patient={clinicalPatient}
          canCreate={canCreateClinicalHistory}
          onClose={() => setClinicalPatient(null)}
        />
      )}

      {selectedPatient && (
        // DEF-S3-25: la ficha se cierra con «×» (Cerrar ficha), no al hacer clic fuera.
        <div className="modal-overlay" role="presentation">
          <div className="modal-card patient-detail" role="dialog" aria-modal="true" aria-labelledby="patient-detail-title">
            <div className="modal-card__heading">
              <div className="patient-modal__title">
                <span className="patient-modal__icon"><PawIcon size={20} /></span>
                <div>
                  <h3 id="patient-detail-title">Ficha de {selectedPatient.name}</h3>
                  <p>{selectedPatient.code} · Solo lectura</p>
                </div>
              </div>
              <button
                type="button"
                className="modal-card__close"
                aria-label="Cerrar ficha"
                onClick={() => setSelectedPatient(null)}
              >
                ×
              </button>
            </div>

            <div className="modal-card__body">
              <dl className="patient-detail__grid">
                <div><dt>Nombre</dt><dd>{selectedPatient.name}</dd></div>
                <div><dt>Código</dt><dd>{selectedPatient.code}</dd></div>
                <div><dt>Especie</dt><dd>{selectedPatient.species.name}</dd></div>
                <div><dt>Raza</dt><dd>{selectedPatient.breed.name}</dd></div>
                <div>
                  <dt>Cliente</dt>
                  <dd>{selectedPatient.client.firstName} {selectedPatient.client.lastName}</dd>
                </div>
                <div><dt>Cédula del cliente</dt><dd>{selectedPatient.client.identification}</dd></div>
                <div>
                  <dt>Estado del cliente</dt>
                  <dd>
                    <span className={`status-badge status-badge--${statusClasses[selectedPatient.client.status]}`}>
                      {statusLabels[selectedPatient.client.status]}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt>Estado</dt>
                  <dd>
                    <span className={`status-badge status-badge--${statusClasses[selectedPatient.status]}`}>
                      {statusLabels[selectedPatient.status]}
                    </span>
                  </dd>
                </div>
                <div><dt>Sexo</dt><dd>{GENDER_LABELS[selectedPatient.gender]}</dd></div>
                <div><dt>Fecha de nacimiento</dt><dd>{selectedPatient.birthDate}</dd></div>
                <div><dt>Peso (kg)</dt><dd>{selectedPatient.weightKg}</dd></div>
                <div><dt>Talla (cm)</dt><dd>{selectedPatient.heightCm}</dd></div>
                <div>
                  <dt>Estado reproductivo</dt>
                  <dd>{REPRODUCTIVE_STATUS_LABELS[selectedPatient.reproductiveStatus]}</dd>
                </div>
                <div><dt>Color</dt><dd>{selectedPatient.color ?? 'No registrado'}</dd></div>
                {selectedPatient.status === 'DEACTIVATED' && (
                  <>
                    <div><dt>Fecha de baja</dt><dd>{selectedPatient.deactivatedAt ? new Date(selectedPatient.deactivatedAt).toLocaleString() : '—'}</dd></div>
                    <div><dt>Responsable de baja</dt><dd>{selectedPatient.deactivatedBy ?? '—'}</dd></div>
                    <div className="patient-detail__full"><dt>Motivo de baja</dt><dd>{selectedPatient.deactivationReason ?? '—'}</dd></div>
                  </>
                )}
              </dl>
              <PatientVaccinationsSection key={selectedPatient.id} patient={selectedPatient} />
              {activationBlockedReason(selectedPatient) && (
                <p className="inline-notice patient-detail__notice" role="note">{activationBlockedReason(selectedPatient)}</p>
              )}
              {(canEdit(selectedPatient) || canActivate(selectedPatient) || (canDeactivate && selectedPatient.status !== 'DEACTIVATED')) && (
                <div className="patient-detail__section-actions">
                  <span className="patient-detail__section-label">Acciones del paciente</span>
                  <div className="patient-detail__action-buttons">
                    {canEdit(selectedPatient) && (
                      <button
                        type="button"
                        className="patient-action-btn patient-action-btn--edit"
                        onClick={() => openEdit(selectedPatient)}
                        disabled={activating}
                      >
                        <EditPatientIcon /> Editar
                      </button>
                    )}
                    {canActivate(selectedPatient) && (
                      <button
                        type="button"
                        className="patient-action-btn patient-action-btn--activate"
                        onClick={() => void handleActivate(selectedPatient)}
                        disabled={activating}
                      >
                        <ActivatePatientIcon /> Activar
                      </button>
                    )}
                    {canDeactivate && selectedPatient.status !== 'DEACTIVATED' && (
                      <button
                        type="button"
                        className="patient-action-btn patient-action-btn--deactivate"
                        onClick={() => { setDeactivatingPatient(selectedPatient); setDeactivationReason(''); setDeactivationError(null); }}
                        disabled={activating}
                      >
                        <DeactivatePatientIcon /> Dar de baja
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {deactivatingPatient && (
        <div className="modal-overlay" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) closeDeactivation(); }}>
          <div className="modal-card patient-modal" role="dialog" aria-modal="true" aria-labelledby="deactivate-patient-title">
            <div className="modal-card__heading">
              <div className="patient-modal__title">
                <span className="patient-modal__icon"><PawIcon size={20} /></span>
                <div>
                  <h3 id="deactivate-patient-title">Dar de baja paciente</h3>
                  <p>{deactivatingPatient.name} ({deactivatingPatient.code}) · {statusLabels[deactivatingPatient.status]} → De baja</p>
                </div>
              </div>
              <button type="button" className="modal-card__close" aria-label="Cerrar" onClick={closeDeactivation} disabled={deactivating}>×</button>
            </div>
            <div className="modal-card__body">
              <p className="inline-notice inline-notice--warning" role="status" style={{ marginBottom: 16 }}>Esta acción es definitiva. El paciente no podrá usarse en nuevas transacciones ni reactivarse, pero su historial clínico se conservará en modo solo lectura.</p>
              <div className="field">
                <textarea
                  id="deactivation-reason"
                  aria-label="Motivo de la baja"
                  className="patient-deactivate-reason"
                  placeholder="Motivo de la baja *"
                  value={deactivationReason}
                  maxLength={DEACTIVATION_REASON_MAX}
                  onChange={(e) => setDeactivationReason(e.target.value)}
                  disabled={deactivating}
                  rows={4}
                />
                <div className="field__meta"><span>{deactivationError ? <span className="field__error">{deactivationError}</span> : ' '}</span><span>{deactivationReason.length}/{DEACTIVATION_REASON_MAX}</span></div>
              </div>
              <div className="patient-detail__actions">
                <button type="button" className="button button--ghost" onClick={closeDeactivation} disabled={deactivating}>Cancelar</button>
                <button type="button" className="button button--danger" onClick={() => void confirmDeactivation()} disabled={deactivating}>{deactivating ? 'Guardando…' : 'Confirmar baja'}</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {editingPatient && (
        <div
          className="modal-overlay"
          role="presentation"
        >
          <div className="modal-card patient-modal" role="dialog" aria-modal="true" aria-labelledby="patient-edit-title">
            <div className="modal-card__heading">
              <div className="patient-modal__title">
                <span className="patient-modal__icon"><PawIcon size={20} /></span>
                <div>
                  <h3 id="patient-edit-title">Editar paciente</h3>
                  <p>El código y el cliente asociado no se modifican.</p>
                </div>
              </div>
              <button type="button" className="modal-card__close" aria-label="Cerrar" onClick={closeEdit} disabled={saving}>
                ×
              </button>
            </div>

            <div className="modal-card__body">
              <PatientEditForm
                patient={editingPatient}
                species={species}
                speciesLoading={speciesLoading}
                loadBreeds={loadBreeds}
                onSubmit={handleUpdate}
                onCancel={closeEdit}
                isLoading={saving}
              />
            </div>
          </div>
        </div>
      )}

      {inactivatingPatient && (
        <div
          className="modal-overlay"
          role="presentation"
          onMouseDown={(event) => { if (event.target === event.currentTarget && !inactivating) setInactivatingPatient(null); }}
        >
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="patient-inactivate-title">
            <div className="modal-card__heading">
              <div>
                <h3 id="patient-inactivate-title">Inactivar paciente</h3>
                <p>{inactivatingPatient.name} ({inactivatingPatient.code}) · Activo → Inactivo</p>
              </div>
              <button type="button" className="modal-card__close" aria-label="Cerrar" onClick={() => setInactivatingPatient(null)} disabled={inactivating}>×</button>
            </div>
            <div className="modal-card__body">
              <p>El paciente no podrá ser seleccionado en nuevas citas mientras esté inactivo. Sus datos e historial clínico se conservarán.</p>
              <div className="patient-detail__actions">
                <button type="button" className="button button--ghost" onClick={() => setInactivatingPatient(null)} disabled={inactivating}>Cancelar</button>
                <button type="button" className="button button--primary" onClick={() => void confirmInactivate()} disabled={inactivating}>
                  {inactivating ? 'Inactivando…' : 'Confirmar'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {isModalOpen && (
        <div
          className="modal-overlay"
          role="presentation"
          onMouseDown={(event) => { if (event.target === event.currentTarget) closeModal(); }}
        >
          <div className="modal-card patient-modal" role="dialog" aria-modal="true" aria-labelledby="patient-modal-title">
            <div className="modal-card__heading">
              <div className="patient-modal__title">
                <span className="patient-modal__icon"><PawIcon size={20} /></span>
                <div>
                  <h3 id="patient-modal-title">Datos del paciente</h3>
                  <p>El código identificador se asigna automáticamente al guardar.</p>
                </div>
              </div>
              <button type="button" className="modal-card__close" aria-label="Cerrar" onClick={closeModal} disabled={saving}>
                ×
              </button>
            </div>

            <div className="modal-card__body">
              <PatientForm
                key={formKey}
                species={species}
                speciesLoading={speciesLoading}
                loadBreeds={loadBreeds}
                searchClients={searchClients}
                onSubmit={handleRegister}
                onCancel={closeModal}
                isLoading={saving}
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
