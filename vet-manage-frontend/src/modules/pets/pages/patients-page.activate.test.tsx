import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastContext } from '../../../common/components/toast-context';
import { ApiError } from '../../../infrastructure/api/http-client';
import { patientApi } from '../services/patient.service';
import type { PatientSearchItem } from '../types';
import { PatientsPage } from './patients-page';

vi.mock('../services/species.service', () => ({ speciesApi: { listActiveSpecies: vi.fn() } }));
vi.mock('../services/breed.service', () => ({ breedApi: { listActiveBreeds: vi.fn() } }));
vi.mock('../services/patient.service', () => ({
  patientApi: { registerPatient: vi.fn(), searchActiveClients: vi.fn(), searchPatients: vi.fn(), activatePatient: vi.fn() },
}));

let permissions = new Set<string>();
vi.mock('../../auth/auth-context', () => ({ useAuth: () => ({ hasPermission: (key: string) => permissions.has(key) }) }));

const showToast = vi.fn();
const confirm = vi.fn(async () => true);

const nube: PatientSearchItem = {
  id: 'pt-11',
  code: 'PAC-000011',
  name: 'Nube Inactiva',
  gender: 'FEMALE',
  birthDate: '04-04-2022',
  weightKg: 3.5,
  heightCm: 22,
  reproductiveStatus: 'STERILIZED',
  color: 'Gris',
  status: 'INACTIVE',
  client: { identification: '1105016669', firstName: 'Ana', lastName: 'Ruiz', status: 'ACTIVE' as const },
  species: { id: 'sp-2', name: 'Felino' },
  breed: { id: 'br-3', name: 'Mestizo' },
};

async function openRecord(patient: PatientSearchItem, keys: string[]) {
  permissions = new Set(keys);
  vi.mocked(patientApi.searchPatients).mockResolvedValue({ items: [patient], total: 1, page: 1, pageSize: 20, totalPages: 1 });
  render(
    <ToastContext.Provider value={{ showToast, dismissToast: vi.fn(), confirm }}>
      <PatientsPage />
    </ToastContext.Provider>,
  );
  await userEvent.click(await screen.findByRole('button', { name: patient.name }));
  return screen.getByRole('dialog', { name: `Ficha de ${patient.name}` });
}

const RECEPTIONIST = ['pets:read', 'pets:activate'];

describe('PatientsPage – activar paciente (HU-11)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    confirm.mockResolvedValue(true);
    vi.mocked(patientApi.activatePatient).mockResolvedValue({ id: 'pt-11', status: 'ACTIVE' as const });
  });

  // Positivos
  it('confirma «Inactivo → Activo», activa y actualiza la ficha y la fila (Esc. 1)', async () => {
    const record = await openRecord(nube, RECEPTIONIST);

    await userEvent.click(within(record).getByRole('button', { name: 'Activar' }));

    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('pasará de Inactivo a Activo'), 'Sí, activar', 'success');
    expect(patientApi.activatePatient).toHaveBeenCalledWith('pt-11');
    expect(showToast).toHaveBeenCalledWith('Paciente activado exitosamente', 'success');
    // «Activo» aparece dos veces: estado del paciente y estado del cliente.
    await waitFor(() => expect(within(record).getAllByText('Activo')).toHaveLength(2));
    expect(within(record).queryByRole('button', { name: 'Activar' })).not.toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Pacientes' })).getByText('Activo')).toBeInTheDocument();
  });

  it('al cancelar la confirmación no llama a la API y sigue «Inactivo»', async () => {
    confirm.mockResolvedValueOnce(false);
    const record = await openRecord(nube, RECEPTIONIST);

    await userEvent.click(within(record).getByRole('button', { name: 'Activar' }));

    expect(patientApi.activatePatient).not.toHaveBeenCalled();
    expect(within(record).getByText('Inactivo')).toBeInTheDocument();
  });

  // Negativos
  it.each([['De baja', 'DEACTIVATED'], ['Activo', 'ACTIVE']] as const)('no muestra «Activar» para un paciente %s (Esc. 4)', async (_, status) => {
    const record = await openRecord({ ...nube, status }, RECEPTIONIST);

    expect(within(record).queryByRole('button', { name: 'Activar' })).not.toBeInTheDocument();
  });

  it.each([
    ['Veterinario', ['pets:read', 'pets:update']],
    ['Técnico Veterinario', ['pets:read']],
  ])('no muestra «Activar» al %s', async (_, keys) => {
    const record = await openRecord(nube, keys);

    expect(within(record).queryByRole('button', { name: 'Activar' })).not.toBeInTheDocument();
  });

  it('si la API rechaza, muestra su mensaje y el paciente sigue «Inactivo»', async () => {
    vi.mocked(patientApi.activatePatient).mockRejectedValueOnce(new ApiError('No se puede activar un paciente dado de baja', 400));
    const record = await openRecord(nube, RECEPTIONIST);

    await userEvent.click(within(record).getByRole('button', { name: 'Activar' }));

    expect(showToast).toHaveBeenCalledWith('No se puede activar un paciente dado de baja', 'error');
    expect(within(record).getByText('Inactivo')).toBeInTheDocument();
    expect(within(record).getByRole('button', { name: 'Activar' })).toBeEnabled();
  });

  it('deshabilita los botones mientras se activa', async () => {
    let resolve!: (value: { id: string; status: 'ACTIVE' }) => void;
    vi.mocked(patientApi.activatePatient).mockReturnValueOnce(new Promise((done) => { resolve = done; }));
    const record = await openRecord(nube, RECEPTIONIST);

    await userEvent.click(within(record).getByRole('button', { name: 'Activar' }));

    expect(within(record).getByRole('button', { name: 'Activar' })).toBeDisabled();
    resolve({ id: 'pt-11', status: 'ACTIVE' as const });
    // «Activo» aparece dos veces: estado del paciente y estado del cliente.
    await waitFor(() => expect(within(record).getAllByText('Activo')).toHaveLength(2));
  });

  // DEF-S3-35 y DEF-S3-36: el cliente debe estar activo para activar a su paciente.
  it.each([
    ['dado de baja', 'DEACTIVATED', 'El cliente está dado de baja: este paciente no se puede activar.'],
    ['inactivo', 'INACTIVE', 'Active primero al cliente para poder activar a este paciente.'],
  ] as const)('con el cliente %s no muestra «Activar» y explica por qué', async (_, clientStatus, notice) => {
    const record = await openRecord({ ...nube, client: { ...nube.client, status: clientStatus } }, RECEPTIONIST);

    expect(within(record).queryByRole('button', { name: 'Activar' })).not.toBeInTheDocument();
    expect(within(record).getByRole('note')).toHaveTextContent(notice);
  });

  // DEF-S3-38: «Activar» también está en la columna «Acciones» de la lista.
  it('activa desde la columna «Acciones» sin abrir la ficha', async () => {
    permissions = new Set(RECEPTIONIST);
    vi.mocked(patientApi.searchPatients).mockResolvedValue({ items: [nube], total: 1, page: 1, pageSize: 20, totalPages: 1 });
    render(
      <ToastContext.Provider value={{ showToast, dismissToast: vi.fn(), confirm }}>
        <PatientsPage />
      </ToastContext.Provider>,
    );

    await userEvent.click(await screen.findByRole('button', { name: 'Activar a Nube Inactiva' }));

    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('pasará de Inactivo a Activo'), 'Sí, activar', 'success');
    expect(patientApi.activatePatient).toHaveBeenCalledWith('pt-11');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Pacientes' });
    expect(await within(table).findByText('Activo')).toBeInTheDocument();
    expect(within(table).queryByRole('button', { name: 'Activar a Nube Inactiva' })).not.toBeInTheDocument();
  });

  it.each(['INACTIVE', 'DEACTIVATED'] as const)('no muestra «Activar» en la lista si el cliente está %s', async (clientStatus) => {
    permissions = new Set(RECEPTIONIST);
    vi.mocked(patientApi.searchPatients).mockResolvedValue({
      items: [{ ...nube, client: { ...nube.client, status: clientStatus } }], total: 1, page: 1, pageSize: 20, totalPages: 1,
    });
    render(
      <ToastContext.Provider value={{ showToast, dismissToast: vi.fn(), confirm }}>
        <PatientsPage />
      </ToastContext.Provider>,
    );

    await screen.findByRole('table', { name: 'Pacientes' });
    expect(screen.queryByRole('button', { name: 'Activar a Nube Inactiva' })).not.toBeInTheDocument();
  });

  it('no muestra «Activar» en la lista sin el permiso pets:activate', async () => {
    permissions = new Set(['pets:read']);
    vi.mocked(patientApi.searchPatients).mockResolvedValue({ items: [nube], total: 1, page: 1, pageSize: 20, totalPages: 1 });
    render(
      <ToastContext.Provider value={{ showToast, dismissToast: vi.fn(), confirm }}>
        <PatientsPage />
      </ToastContext.Provider>,
    );

    await screen.findByRole('table', { name: 'Pacientes' });
    expect(screen.queryByRole('button', { name: 'Activar a Nube Inactiva' })).not.toBeInTheDocument();
  });
});
