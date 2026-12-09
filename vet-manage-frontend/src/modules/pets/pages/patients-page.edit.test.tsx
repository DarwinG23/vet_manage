import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastContext } from '../../../common/components/toast-context';
import { ApiError } from '../../../infrastructure/api/http-client';
import { breedApi } from '../services/breed.service';
import { patientApi } from '../services/patient.service';
import { speciesApi } from '../services/species.service';
import type { PatientSearchItem } from '../types';
import { PatientsPage } from './patients-page';

vi.mock('../services/species.service', () => ({ speciesApi: { listActiveSpecies: vi.fn() } }));
vi.mock('../services/breed.service', () => ({ breedApi: { listActiveBreeds: vi.fn() } }));
vi.mock('../services/patient.service', () => ({
  patientApi: { registerPatient: vi.fn(), searchActiveClients: vi.fn(), searchPatients: vi.fn(), updatePatient: vi.fn() },
}));

let permissions = new Set<string>();
vi.mock('../../auth/auth-context', () => ({ useAuth: () => ({ hasPermission: (key: string) => permissions.has(key) }) }));

const showToast = vi.fn();

const firulais: PatientSearchItem = {
  id: 'pt-1',
  code: 'PAC-000001',
  name: 'Firulais',
  gender: 'MALE',
  birthDate: '10-05-2024',
  weightKg: 12.5,
  heightCm: 45,
  reproductiveStatus: 'STERILIZED',
  color: 'Café',
  status: 'ACTIVE',
  client: { identification: '0961441234', firstName: 'Ana', lastName: 'Pérez', status: 'ACTIVE' as const },
  species: { id: 'sp-1', name: 'Canino' },
  breed: { id: 'br-1', name: 'Labrador' },
};

function renderWith(patient: PatientSearchItem, keys: string[]) {
  permissions = new Set(keys);
  vi.mocked(patientApi.searchPatients).mockResolvedValue({ items: [patient], total: 1, page: 1, pageSize: 20, totalPages: 1 });
  render(
    <ToastContext.Provider value={{ showToast, dismissToast: vi.fn(), confirm: vi.fn(async () => true) }}>
      <PatientsPage />
    </ToastContext.Provider>,
  );
}

async function openRecord(name = 'Firulais') {
  await userEvent.click(await screen.findByRole('button', { name }));
  return screen.getByRole('dialog', { name: `Ficha de ${name}` });
}

async function openEdit(patient: PatientSearchItem = firulais) {
  renderWith(patient, ['pets:read', 'pets:update']);
  const record = await openRecord(patient.name);
  await userEvent.click(within(record).getByRole('button', { name: 'Editar' }));
  const dialog = screen.getByRole('dialog', { name: 'Editar paciente' });
  await waitFor(() => expect(within(dialog).getByLabelText(/Raza/)).toBeEnabled());
  return dialog;
}

describe('PatientsPage – editar paciente (HU-08)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(speciesApi.listActiveSpecies).mockResolvedValue([{ id: 'sp-1', name: 'Canino' }, { id: 'sp-2', name: 'Felino' }]);
    vi.mocked(breedApi.listActiveBreeds).mockImplementation(async (speciesId) =>
      speciesId === 'sp-1' ? [{ id: 'br-1', name: 'Labrador' }, { id: 'br-2', name: 'Mestizo' }] : [{ id: 'br-3', name: 'Persa' }]);
  });

  // Visibilidad
  it.each([['Activo', 'ACTIVE'], ['Inactivo', 'INACTIVE']] as const)('muestra «Editar» para un paciente %s con pets:update', async (_, status) => {
    renderWith({ ...firulais, status }, ['pets:read', 'pets:update']);

    const record = await openRecord();

    expect(within(record).getByRole('button', { name: 'Editar' })).toBeInTheDocument();
  });

  it('no muestra «Editar» para un paciente dado de baja (Esc. 8)', async () => {
    renderWith({ ...firulais, status: 'DEACTIVATED' }, ['pets:read', 'pets:update']);

    const record = await openRecord();

    expect(within(record).queryByRole('button', { name: 'Editar' })).not.toBeInTheDocument();
  });

  it('no muestra «Editar» al Técnico Veterinario, que solo consulta (Esc. 9)', async () => {
    renderWith(firulais, ['pets:read']);

    const record = await openRecord();

    expect(within(record).queryByRole('button', { name: 'Editar' })).not.toBeInTheDocument();
    expect(within(record).getByText('Firulais', { selector: 'dd' })).toBeInTheDocument();
  });

  // Formulario
  it('precarga los datos y muestra el código y el cliente en solo lectura (Esc. 7)', async () => {
    const dialog = await openEdit();

    expect(within(dialog).getByLabelText(/Nombre/)).toHaveValue('Firulais');
    expect(within(dialog).getByLabelText(/Peso/)).toHaveValue('12.5');
    expect(within(dialog).getByLabelText(/Raza/)).toHaveValue('br-1');
    expect(within(dialog).getByText('PAC-000001')).toBeInTheDocument();
    expect(within(dialog).queryByRole('textbox', { name: /código|cliente/i })).not.toBeInTheDocument();
  });

  it('envía solo el peso modificado, actualiza la ficha y muestra el mensaje (Esc. 3)', async () => {
    vi.mocked(patientApi.updatePatient).mockResolvedValue({ ...firulais, weightKg: 13 });
    const dialog = await openEdit();

    await userEvent.clear(within(dialog).getByLabelText(/Peso/));
    await userEvent.type(within(dialog).getByLabelText(/Peso/), '13');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));

    expect(patientApi.updatePatient).toHaveBeenCalledWith('pt-1', { weightKg: 13 });
    expect(showToast).toHaveBeenCalledWith('Datos del paciente actualizados exitosamente', 'success');
    const record = await screen.findByRole('dialog', { name: 'Ficha de Firulais' });
    expect(within(record).getByText('13')).toBeInTheDocument();
  });

  it('envía el color vacío como null (Esc. 4)', async () => {
    vi.mocked(patientApi.updatePatient).mockResolvedValue({ ...firulais, color: null });
    const dialog = await openEdit();

    await userEvent.clear(within(dialog).getByLabelText(/Color/));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));

    expect(patientApi.updatePatient).toHaveBeenCalledWith('pt-1', { color: null });
  });

  it('al cambiar la especie limpia la raza y exige elegir otra', async () => {
    const dialog = await openEdit();

    await userEvent.selectOptions(within(dialog).getByLabelText(/Especie/), 'sp-2');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));

    expect(patientApi.updatePatient).not.toHaveBeenCalled();
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Por favor, complete todos los campos obligatorios');
  });

  it('sin cambios no llama a la API y avisa', async () => {
    const dialog = await openEdit();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));

    expect(patientApi.updatePatient).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith('No hay cambios para guardar', 'info');
  });

  // Negativos
  it('no envía con el nombre vacío y resalta el campo (Esc. 2)', async () => {
    const dialog = await openEdit();

    await userEvent.clear(within(dialog).getByLabelText(/Nombre/));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));

    expect(patientApi.updatePatient).not.toHaveBeenCalled();
    expect(within(dialog).getByLabelText(/Nombre/)).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Por favor, complete todos los campos obligatorios');
  });

  it.each([
    ['31-02-2024', 'Fecha de nacimiento inválida'],
    ['01-01-2999', 'La fecha de nacimiento no puede ser posterior a la fecha actual'],
    ['01-01-1900', 'La fecha de nacimiento supera la edad máxima permitida de 50 años (el paciente tendría'],
  ])('no envía la fecha de nacimiento inválida %s y explica el error una sola vez (Esc. 5)', async (date, message) => {
    const dialog = await openEdit();

    await userEvent.clear(within(dialog).getByLabelText(/Fecha de nacimiento/));
    await userEvent.type(within(dialog).getByLabelText(/Fecha de nacimiento/), date.replace(/-/g, ''));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));

    expect(patientApi.updatePatient).not.toHaveBeenCalled();
    expect(within(dialog).getAllByText(message, { exact: false })).toHaveLength(1);
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Fecha de nacimiento/)).toHaveAttribute('aria-invalid', 'true');
  });

  it.each([['0'], ['0,00'], ['abc']])('no envía el peso %s e indica el campo (Esc. 6)', async (weight) => {
    const dialog = await openEdit();

    await userEvent.clear(within(dialog).getByLabelText(/Peso/));
    await userEvent.type(within(dialog).getByLabelText(/Peso/), weight);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));

    expect(patientApi.updatePatient).not.toHaveBeenCalled();
    expect(within(dialog).getByLabelText(/Peso/)).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialog).getByLabelText(/Talla/)).toHaveAttribute('aria-invalid', 'false');
  });

  it('si la API rechaza, mantiene el formulario abierto con su mensaje', async () => {
    vi.mocked(patientApi.updatePatient).mockRejectedValue(
      new ApiError('La raza seleccionada no está disponible', 409, { errors: ['breedId'] }),
    );
    const dialog = await openEdit();

    await userEvent.selectOptions(within(dialog).getByLabelText(/Raza/), 'br-2');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));

    expect(await within(dialog).findByText('La raza seleccionada no está disponible')).toBeInTheDocument();
    expect(within(dialog).getAllByText('La raza seleccionada no está disponible')).toHaveLength(1);
    expect(screen.getByRole('dialog', { name: 'Editar paciente' })).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Raza/)).toHaveAttribute('aria-invalid', 'true');
  });

  it('«Cancelar» vuelve a la ficha sin llamar a la API', async () => {
    const dialog = await openEdit();

    await userEvent.type(within(dialog).getByLabelText(/Nombre/), ' Jr.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

    expect(patientApi.updatePatient).not.toHaveBeenCalled();
    const record = screen.getByRole('dialog', { name: 'Ficha de Firulais' });
    expect(within(record).getByText('Firulais', { selector: 'dd' })).toBeInTheDocument();
  });

  // Valor límite
  it('acepta un peso de 0,01 y rechaza más de 1500 kg (DEF-S3-22)', async () => {
    vi.mocked(patientApi.updatePatient).mockResolvedValue({ ...firulais, weightKg: 0.01 });
    const dialog = await openEdit();
    const weight = within(dialog).getByLabelText(/Peso/);

    await userEvent.clear(weight);
    await userEvent.type(weight, '1500,01');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(within(dialog).getAllByText('El peso no puede superar 1500 kg')).toHaveLength(1);
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();

    await userEvent.clear(weight);
    await userEvent.type(weight, '0,01');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(patientApi.updatePatient).toHaveBeenCalledWith('pt-1', { weightKg: 0.01 });
  });

  it('muestra la raza actual aunque ya no esté activa', async () => {
    const dialog = await openEdit({ ...firulais, breed: { id: 'br-old', name: 'Antigua' } });

    expect(within(dialog).getByLabelText(/Raza/)).toHaveValue('br-old');
    expect(within(dialog).getByRole('option', { name: 'Antigua (inactiva)' })).toBeInTheDocument();
  });

  // DEF-S3-23: un paciente de un cliente dado de baja queda en solo lectura.
  it('no muestra «Editar» si el cliente del paciente está dado de baja', async () => {
    renderWith({ ...firulais, client: { ...firulais.client, status: 'DEACTIVATED' } }, ['pets:read', 'pets:update']);

    const record = await openRecord();

    expect(within(record).queryByRole('button', { name: 'Editar' })).not.toBeInTheDocument();
  });

  it('muestra «Editar» si el cliente está inactivo', async () => {
    renderWith({ ...firulais, client: { ...firulais.client, status: 'INACTIVE' } }, ['pets:read', 'pets:update']);

    const record = await openRecord();

    expect(within(record).getByRole('button', { name: 'Editar' })).toBeInTheDocument();
  });

  // DEF-S3-25: clic fuera de la ficha o de la edición no las cierra ni pierde cambios.
  it('hacer clic fuera de la ficha no la cierra', async () => {
    renderWith(firulais, ['pets:read', 'pets:update']);
    const record = await openRecord();

    fireEvent.mouseDown(record.parentElement!);

    expect(screen.getByRole('dialog', { name: 'Ficha de Firulais' })).toBeInTheDocument();
  });

  it('hacer clic fuera de «Editar paciente» no la cierra ni pierde lo escrito', async () => {
    const dialog = await openEdit();
    await userEvent.clear(within(dialog).getByLabelText(/Nombre/));
    await userEvent.type(within(dialog).getByLabelText(/Nombre/), 'Luna Prueba');

    fireEvent.mouseDown(dialog.parentElement!);

    const stillOpen = screen.getByRole('dialog', { name: 'Editar paciente' });
    expect(within(stillOpen).getByLabelText(/Nombre/)).toHaveValue('Luna Prueba');
  });

  // DEF-S3-26: peso y talla no aceptan letras al escribir.
  it('peso y talla ignoran las letras al escribir', async () => {
    const dialog = await openEdit();
    const weight = within(dialog).getByLabelText(/Peso/);
    const height = within(dialog).getByLabelText(/Talla/);

    await userEvent.clear(weight);
    await userEvent.type(weight, 'abc');
    await userEvent.clear(height);
    await userEvent.type(height, 'x4y2');

    expect(weight).toHaveValue('');
    expect(height).toHaveValue('42');
  });
});
