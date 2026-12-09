import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastContext } from '../../../common/components/toast-context';
import { ApiError } from '../../../infrastructure/api/http-client';
import { vaccinationsApi } from '../services/vaccinations-api';
import type { Vaccination } from '../types';
import { PatientVaccinationsSection } from './patient-vaccinations-section';

vi.mock('../services/vaccinations-api', () => ({
  vaccinationsApi: { listVaccines: vi.fn(), listByPatient: vi.fn(), register: vi.fn(), update: vi.fn(), listChanges: vi.fn() },
}));

let permissions = new Set<string>();
vi.mock('../../auth/auth-context', () => ({ useAuth: () => ({ hasPermission: (key: string) => permissions.has(key) }) }));

const showToast = vi.fn();
const patient: { id: string; name: string; status: 'ACTIVE' | 'INACTIVE' | 'DEACTIVATED'; birthDate: string; weightKg: number } = {
  id: 'pt-1', name: 'Firulais', status: 'ACTIVE', birthDate: '10-05-2024', weightKg: 12.5,
};

const rabia: Vaccination = {
  id: 'v-1',
  vaccineId: 'static-rabia',
  vaccineName: 'Rabia',
  laboratory: 'Zoetis',
  lot: 'A123',
  dose: '1 ml',
  doseAmount: 1,
  doseUnit: 'ML',
  applicationDate: '15-05-2026',
  nextDoseDate: '15-05-2027',
  observations: null,
  status: 'ACTIVE',
  voidReason: null,
  voidedAt: null,
  voidedBy: null,
  appliedBy: { id: 'u-vet', fullName: 'Valeria Veterinaria QA' },
  registeredAt: '2026-05-15T16:30:00.000Z',
};

const VET = ['vaccinations:read', 'vaccinations:create'];
const VET_UPDATE = [...VET, 'vaccinations:update'];

function renderSection(keys: string[], overrides: Partial<typeof patient> = {}) {
  permissions = new Set(keys);
  render(
    <ToastContext.Provider value={{ showToast, dismissToast: vi.fn(), confirm: vi.fn(async () => true) }}>
      <PatientVaccinationsSection patient={{ ...patient, ...overrides }} />
    </ToastContext.Provider>,
  );
}

async function openForm() {
  renderSection(VET);
  await userEvent.click(await screen.findByRole('button', { name: 'Registrar vacunación' }));
  const form = screen.getByRole('form', { name: 'Registrar vacunación' });
  await within(form).findByRole('option', { name: 'Rabia' });
  return form;
}

async function fillValid(form: HTMLElement) {
  await userEvent.selectOptions(within(form).getByLabelText(/Vacuna/), 'static-rabia');
  await userEvent.type(within(form).getByLabelText(/Fecha de aplicación/), '15052026');
  await userEvent.type(within(form).getByLabelText(/Lote/), 'A123');
  await userEvent.type(within(form).getByLabelText(/Dosis/), '1 ml');
}

async function openEdit() {
  renderSection(VET_UPDATE);
  const table = await screen.findByRole('table', { name: 'Vacunaciones del paciente' });
  await userEvent.click(within(table).getByRole('button', { name: /Editar vacunación/ }));
  const form = await screen.findByRole('form', { name: 'Editar vacunación' });
  await within(form).findByRole('option', { name: 'Rabia' });
  return form;
}

const loteChange = {
  id: 'c-1',
  field: 'lot',
  fieldLabel: 'Lote',
  previousValue: 'A123',
  newValue: 'B456',
  changedBy: { id: 'u-vet', fullName: 'Valeria Veterinaria QA' },
  changedAt: '2026-12-02T15:30:00.000Z',
  changedAtLabel: '02-12-2026 10:30',
};

describe('PatientVaccinationsSection (HU-21)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(vaccinationsApi.listByPatient).mockResolvedValue([rabia]);
    vi.mocked(vaccinationsApi.listVaccines).mockResolvedValue([
      { id: 'static-rabia', name: 'Rabia', laboratory: 'Zoetis' },
      { id: 'static-triple-felina', name: 'Triple felina', laboratory: 'Boehringer Ingelheim' },
    ]);
    vi.mocked(vaccinationsApi.listChanges).mockResolvedValue([]);
  });

  // Visibilidad por rol y estado
  it('muestra la lista con responsable y fecha de registro DD-MM-AAAA HH:mm', async () => {
    renderSection(VET);

    const table = await screen.findByRole('table', { name: 'Vacunaciones del paciente' });
    expect(within(table).getByText('Rabia')).toBeInTheDocument();
    await userEvent.click(within(table).getByRole('button', { name: 'Ver detalle' }));
    const detail = await screen.findByRole('region', { name: 'Detalle de vacunación' });
    expect(within(detail).getByText('Valeria Veterinaria QA')).toBeInTheDocument();
    expect(within(detail).getByText('15-05-2026 11:30')).toBeInTheDocument();
  });

  it('abre el detalle de solo lectura y carga su historial de cambios', async () => {
    renderSection(VET);
    const table = await screen.findByRole('table', { name: 'Vacunaciones del paciente' });

    await userEvent.click(within(table).getByRole('button', { name: 'Ver detalle' }));

    const detail = await screen.findByRole('region', { name: 'Detalle de vacunación' });
    expect(within(detail).getByText('Zoetis')).toBeInTheDocument();
    expect(within(detail).getByText('A123')).toBeInTheDocument();
    expect(within(detail).getByText('1 ml')).toBeInTheDocument();
    expect(within(detail).getByText('15-05-2026 11:30')).toBeInTheDocument();
    expect(within(detail).getByText('Vigente')).toBeInTheDocument();
    expect(vaccinationsApi.listChanges).toHaveBeenCalledWith('pt-1', 'v-1');
  });

  it('mantiene las anuladas en la lista e identifica motivo, usuario y fecha de anulación en el detalle', async () => {
    const voided: Vaccination = {
      ...rabia,
      status: 'VOIDED',
      voidReason: 'Lote contaminado',
      voidedAt: '2026-06-01T16:30:00.000Z',
      voidedBy: { id: 'u-vet-2', fullName: 'Mateo Técnico' },
    };
    vi.mocked(vaccinationsApi.listByPatient).mockResolvedValueOnce([voided]);
    renderSection(VET);
    const table = await screen.findByRole('table', { name: 'Vacunaciones del paciente' });

    expect(within(table).getByText('Anulada')).toBeInTheDocument();
    expect(within(table).queryByRole('button', { name: 'Editar vacunación Rabia' })).not.toBeInTheDocument();
    await userEvent.click(within(table).getByRole('button', { name: 'Ver detalle' }));

    const detail = await screen.findByRole('region', { name: 'Detalle de vacunación' });
    expect(within(detail).getByText('Lote contaminado')).toBeInTheDocument();
    expect(within(detail).getByText('Mateo Técnico')).toBeInTheDocument();
    expect(within(detail).getByText('01-06-2026 11:30')).toBeInTheDocument();
    expect(within(detail).getByText('Esta vacunación no forma parte del esquema vigente del paciente.')).toBeInTheDocument();
  });

  it('no muestra la sección sin vaccinations:read (Recepcionista)', () => {
    renderSection(['pets:read', 'pets:update']);

    expect(screen.queryByRole('heading', { name: 'Vacunaciones' })).not.toBeInTheDocument();
    expect(vaccinationsApi.listByPatient).not.toHaveBeenCalled();
  });

  it.each([['Inactivo', 'INACTIVE'], ['De baja', 'DEACTIVATED']] as const)('no muestra acciones de registro/edición para un paciente %s', async (_, status) => {
    renderSection(VET, { status });

    await screen.findByRole('table', { name: 'Vacunaciones del paciente' });
    expect(screen.queryByRole('button', { name: 'Registrar vacunación' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Editar vacunación Rabia' })).not.toBeInTheDocument();
  });

  it('avisa cuando el paciente no tiene vacunaciones', async () => {
    vi.mocked(vaccinationsApi.listByPatient).mockResolvedValueOnce([]);
    renderSection(VET);

    expect(await screen.findByText('El paciente no tiene vacunaciones registradas')).toBeInTheDocument();
  });

  // Formulario
  it('muestra el peso vigente en el encabezado (Esc. 9) y el aviso de selección en desarrollo para QA', async () => {
    const form = await openForm();

    expect(within(form).getByText('Peso vigente: 12,5 kg')).toBeInTheDocument();
    expect(within(form).getByRole('note')).toHaveTextContent(
      'Selección de vacuna en desarrollo: por ahora se usa una lista fija; se conectará con el inventario (Módulo 3). Este apartado no forma parte de las pruebas de QA.',
    );
    expect(within(form).queryByLabelText(/Responsable/)).not.toBeInTheDocument();
  });

  it('completa el laboratorio al elegir la vacuna (solo lectura)', async () => {
    const form = await openForm();

    await userEvent.selectOptions(within(form).getByLabelText(/Vacuna/), 'static-triple-felina');

    expect(within(form).getByLabelText(/Laboratorio/)).toHaveValue('Boehringer Ingelheim');
    expect(within(form).getByLabelText(/Laboratorio/)).toHaveAttribute('readonly');
  });

  it('registra, cierra el formulario, agrega la vacunación arriba y muestra el mensaje (Esc. 1)', async () => {
    vi.mocked(vaccinationsApi.register).mockResolvedValue({ ...rabia, id: 'v-2', applicationDate: '02-12-2026', lot: 'B77' });
    const form = await openForm();
    await fillValid(form);

    await userEvent.click(within(form).getByRole('button', { name: 'Guardar' }));

    expect(vaccinationsApi.register).toHaveBeenCalledWith('pt-1', {
      applicationDate: '15-05-2026', vaccineId: 'static-rabia', lot: 'A123', dose: '1 ml',
    });
    expect(showToast).toHaveBeenCalledWith('Vacunación registrada exitosamente', 'success');
    expect(screen.queryByRole('form', { name: 'Registrar vacunación' })).not.toBeInTheDocument();
    const rows = within(screen.getByRole('table', { name: 'Vacunaciones del paciente' })).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('02-12-2026');
  });

  it('no envía con obligatorios vacíos y los resalta (Esc. 3)', async () => {
    const form = await openForm();

    await userEvent.click(within(form).getByRole('button', { name: 'Guardar' }));

    expect(vaccinationsApi.register).not.toHaveBeenCalled();
    expect(within(form).getByRole('alert')).toHaveTextContent('Por favor, complete todos los campos obligatorios');
    expect(within(form).getByLabelText(/Lote/)).toHaveAttribute('aria-invalid', 'true');
  });

  it('no envía una dosis «0 ml» y resalta el campo (Esc. 6)', async () => {
    const form = await openForm();
    await fillValid(form);
    await userEvent.clear(within(form).getByLabelText(/Dosis/));
    await userEvent.type(within(form).getByLabelText(/Dosis/), '0 ml');

    await userEvent.click(within(form).getByRole('button', { name: 'Guardar' }));

    expect(vaccinationsApi.register).not.toHaveBeenCalled();
    expect(within(form).getByLabelText(/Dosis/)).toHaveAttribute('aria-invalid', 'true');
  });

  it('si la API rechaza, mantiene el formulario con su mensaje', async () => {
    vi.mocked(vaccinationsApi.register).mockRejectedValue(
      new ApiError('Solo se pueden registrar vacunaciones de pacientes activos', 409),
    );
    const form = await openForm();
    await fillValid(form);

    await userEvent.click(within(form).getByRole('button', { name: 'Guardar' }));

    expect(await within(form).findByRole('alert')).toHaveTextContent('Solo se pueden registrar vacunaciones de pacientes activos');
    expect(within(form).getByRole('button', { name: 'Guardar' })).toBeEnabled();
  });

  // Un error se muestra una sola vez: en general si afecta a varios campos, bajo el campo si es de uno solo.
  it('una vacunación duplicada muestra el mensaje una sola vez, como mensaje general (DEF-S3-48)', async () => {
    const duplicate = 'Ya existe una vacunación con la misma vacuna, fecha de aplicación y lote para este paciente';
    vi.mocked(vaccinationsApi.register).mockRejectedValue(
      new ApiError(duplicate, 409, { errors: ['vaccineId', 'applicationDate', 'lot'] }),
    );
    const form = await openForm();
    await fillValid(form);

    await userEvent.click(within(form).getByRole('button', { name: 'Guardar' }));

    expect(await within(form).findByRole('alert')).toHaveTextContent(duplicate);
    expect(within(form).getAllByText(duplicate)).toHaveLength(1);
  });

  it('un rechazo del API sobre un solo campo se muestra solo bajo ese campo', async () => {
    const message = 'El lote solo admite letras, números y guiones, hasta 20 caracteres';
    vi.mocked(vaccinationsApi.register).mockRejectedValue(new ApiError(message, 400, { errors: ['lot'] }));
    const form = await openForm();
    await fillValid(form);

    await userEvent.click(within(form).getByRole('button', { name: 'Guardar' }));

    expect(await within(form).findByText(message)).toBeInTheDocument();
    expect(within(form).getAllByText(message)).toHaveLength(1);
    expect(within(form).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(form).getByLabelText(/Lote/)).toHaveAttribute('aria-invalid', 'true');
  });

  it('una dosis inválida explica el error una sola vez, bajo «Dosis»', async () => {
    const form = await openForm();
    await fillValid(form);
    await userEvent.clear(within(form).getByLabelText(/Dosis/));
    await userEvent.type(within(form).getByLabelText(/Dosis/), '0 ml');

    await userEvent.click(within(form).getByRole('button', { name: 'Guardar' }));

    expect(within(form).getAllByText(/La dosis debe ser una cantidad mayor a cero/)).toHaveLength(1);
    expect(within(form).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('«Cancelar» cierra el formulario sin llamar a la API', async () => {
    const form = await openForm();

    await userEvent.click(within(form).getByRole('button', { name: 'Cancelar' }));

    expect(vaccinationsApi.register).not.toHaveBeenCalled();
    expect(screen.queryByRole('form', { name: 'Registrar vacunación' })).not.toBeInTheDocument();
  });

  // Edición (HU-22)
  it('muestra «Editar» con permiso y precarga los datos con auditoría de solo lectura', async () => {
    const form = await openEdit();

    expect(within(form).getByLabelText(/Fecha de aplicación/)).toHaveValue('15-05-2026');
    expect(within(form).getByLabelText(/Vacuna/)).toHaveValue('static-rabia');
    expect(within(form).getByLabelText(/Laboratorio/)).toHaveValue('Zoetis');
    expect(within(form).getByLabelText(/Lote/)).toHaveValue('A123');
    expect(within(form).getByLabelText(/Dosis/)).toHaveValue('1 ml');
    expect(within(form).getByLabelText(/Próxima vacuna/)).toHaveValue('15-05-2027');
    const meta = within(form).getByLabelText('Datos de auditoría');
    expect(within(meta).getByText(/Valeria Veterinaria QA/)).toBeInTheDocument();
    expect(within(meta).getByText(/15-05-2026 11:30/)).toBeInTheDocument();
    expect(within(form).queryByLabelText(/Responsable/)).not.toBeInTheDocument();
    expect(vaccinationsApi.listChanges).toHaveBeenCalledWith('pt-1', 'v-1');
  });

  it('no muestra «Editar» sin vaccinations:update', async () => {
    renderSection(VET);

    const table = await screen.findByRole('table', { name: 'Vacunaciones del paciente' });
    expect(within(table).queryByRole('button', { name: /Editar vacunación/ })).not.toBeInTheDocument();
  });

  it('preselecciona la vacuna por nombre en registros antiguos sin vaccineId', async () => {
    vi.mocked(vaccinationsApi.listByPatient).mockResolvedValueOnce([{ ...rabia, vaccineId: null }]);
    const form = await openEdit();

    expect(within(form).getByLabelText(/Vacuna/)).toHaveValue('static-rabia');
  });

  it('guarda los cambios, cierra el formulario, actualiza la fila, avisa y recarga el historial', async () => {
    vi.mocked(vaccinationsApi.update).mockResolvedValue({ ...rabia, lot: 'B456' });
    vi.mocked(vaccinationsApi.listChanges)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([loteChange]);
    const form = await openEdit();
    await userEvent.clear(within(form).getByLabelText(/Lote/));
    await userEvent.type(within(form).getByLabelText(/Lote/), 'B456');

    await userEvent.click(within(form).getByRole('button', { name: 'Guardar cambios' }));

    expect(vaccinationsApi.update).toHaveBeenCalledWith('pt-1', 'v-1', {
      applicationDate: '15-05-2026',
      vaccineId: 'static-rabia',
      lot: 'B456',
      dose: '1 ml',
      nextDoseDate: '15-05-2027',
    });
    expect(showToast).toHaveBeenCalledWith('Vacunación actualizada correctamente', 'success');
    expect(screen.queryByRole('form', { name: 'Editar vacunación' })).not.toBeInTheDocument();
    const table = within(screen.getByRole('table', { name: 'Vacunaciones del paciente' }));
    expect(table.getByText('Rabia')).toBeInTheDocument();
    expect(await screen.findByText('Lote: "A123" cambia a "B456"')).toBeInTheDocument();
    expect(vaccinationsApi.listChanges).toHaveBeenCalledTimes(2);
  });

  it('no llama a la API ni agrega historial si no hay cambios', async () => {
    const form = await openEdit();

    await userEvent.click(within(form).getByRole('button', { name: 'Guardar cambios' }));

    expect(vaccinationsApi.update).not.toHaveBeenCalled();
    expect(within(form).getByRole('alert')).toHaveTextContent('No se detectaron cambios para guardar');
    expect(vaccinationsApi.listChanges).toHaveBeenCalledTimes(1);
  });

  it('valida antes de guardar y conserva los datos (Esc. 3)', async () => {
    const form = await openEdit();
    await userEvent.clear(within(form).getByLabelText(/Lote/));

    await userEvent.click(within(form).getByRole('button', { name: 'Guardar cambios' }));

    expect(vaccinationsApi.update).not.toHaveBeenCalled();
    expect(within(form).getByRole('alert')).toHaveTextContent('Por favor, complete todos los campos obligatorios');
    expect(within(form).getByLabelText(/Lote/)).toHaveAttribute('aria-invalid', 'true');
  });

  it('muestra el historial en solo lectura con usuario y fecha/hora', async () => {
    vi.mocked(vaccinationsApi.listChanges).mockResolvedValueOnce([loteChange]);
    await openEdit();

    expect(await screen.findByText('Lote: "A123" cambia a "B456"')).toBeInTheDocument();
    const history = screen.getByRole('region', { name: 'Historial de cambios' });
    expect(within(history).getByText(/Valeria Veterinaria QA/)).toHaveTextContent('02-12-2026 10:30');
    expect(within(history).queryByRole('button')).not.toBeInTheDocument();
  });

  it('carga las vacunas de la especie del paciente (DEF-S3-47)', async () => {
    await openForm();

    expect(vaccinationsApi.listVaccines).toHaveBeenCalledWith('pt-1');
  });

  it('«Dosis» ignora símbolos y letras sueltas al escribir (DEF-S3-49)', async () => {
    const form = await openForm();
    const dose = within(form).getByLabelText(/Dosis/);

    await userEvent.type(dose, '@@');
    expect(dose).toHaveValue('');
    await userEvent.type(dose, 'abc');
    expect(dose).toHaveValue('');
    await userEvent.type(dose, '1 ml');
    expect(dose).toHaveValue('1 ml');
  });
});
