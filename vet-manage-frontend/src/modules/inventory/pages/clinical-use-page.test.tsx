import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../../common/components/toast';
import { ApiError } from '../../../infrastructure/api/http-client';
import { inventoryApi } from '../services/inventory-api';
import type { ClinicalUseResult, Consultation, Product, ProductBatch, ProductDetail } from '../types';
import { ClinicalUsePage } from './clinical-use-page';

vi.mock('../services/inventory-api', () => ({ inventoryApi: {
  listConsultations: vi.fn(), listProducts: vi.fn(), getProduct: vi.fn(), registerClinicalUse: vi.fn(),
} }));

const consultation: Consultation = {
  id: 'cita-1', number: 7, date: '2026-12-08T15:00:00.000Z', patientName: 'Luna', veterinarianName: 'Valentina Ruiz',
};
const product: Product = {
  id: 'product-1', code: 'PR-1', name: 'Antiparasitario X', unitPrice: '10', stock: 40, minimumStock: null,
  category: { id: 'c-1', name: 'Medicamentos' }, brand: { id: 'b-1', name: 'Prueba' }, createdAt: '2026-12-01',
};
const lot = (code: string, availableQuantity: number, expirationStatus: ProductBatch['expirationStatus'] = 'NOT_EXPIRED'): ProductBatch =>
  ({ id: code, code, availableQuantity, expirationStatus, expirationDate: '2027-10-23' });
const detail = (batches: ProductBatch[]): ProductDetail => ({ ...product, batches });

const result: ClinicalUseResult = {
  product: { id: 'product-1', stock: 37 },
  movement: {
    id: 'm-1', type: 'USO_CLINICO', quantity: 3, reason: 'Uso clínico en la consulta N.º 7',
    previousBalance: 20, resultingBalance: 17, occurredAt: '2026-12-08T16:00:00.000Z',
    batch: { id: 'batch-1', code: 'L-ANT-001', product: { id: 'product-1', code: 'PR-1', name: 'Antiparasitario X' } },
    user: { id: 'u-1', firstName: 'Valentina', lastName: 'Ruiz' },
    consultation: { id: 'cita-1', number: 7, date: consultation.date, patientName: 'Luna' },
  },
};

const renderPage = () => render(<MemoryRouter><ToastProvider><ClinicalUsePage /></ToastProvider></MemoryRouter>);

async function fillAndSubmit(quantity: string) {
  const user = userEvent.setup();
  await user.selectOptions(await screen.findByRole('combobox', { name: 'Consulta' }), 'cita-1');
  await user.selectOptions(screen.getByRole('combobox', { name: 'Producto' }), 'product-1');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Registrar salida' })).toBeEnabled());
  await user.type(screen.getByRole('textbox', { name: 'Cantidad utilizada' }), quantity);
  await user.click(screen.getByRole('button', { name: 'Registrar salida' }));
  return user;
}

const confirmWith = async (user: ReturnType<typeof userEvent.setup>) =>
  user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Confirmar salida' }));

describe('ClinicalUsePage (HU-07)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(inventoryApi.listConsultations).mockResolvedValue([consultation]);
    vi.mocked(inventoryApi.listProducts).mockResolvedValue([product]);
    vi.mocked(inventoryApi.getProduct).mockResolvedValue(detail([lot('L-ANT-001', 20), lot('L-ANT-002', 20)]));
    vi.mocked(inventoryApi.registerClinicalUse).mockResolvedValue(result);
  });

  it('escenario 1: registra la salida y muestra el lote, las existencias y el responsable', async () => {
    renderPage();
    const user = await fillAndSubmit('3');
    expect(inventoryApi.registerClinicalUse).not.toHaveBeenCalled();
    await confirmWith(user);

    expect(await screen.findByText('L-ANT-001')).toBeInTheDocument();
    expect(inventoryApi.registerClinicalUse).toHaveBeenCalledExactlyOnceWith({ appointmentId: 'cita-1', productId: 'product-1', quantity: 3 });
    expect(screen.getByText(/Uso clínico en la consulta N.º 7 .* Valentina Ruiz/)).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Antiparasitario X \(Existencias: 37\)/ })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Consulta' })).toHaveValue('cita-1');
    expect(screen.getByRole('textbox', { name: 'Cantidad utilizada' })).toHaveValue('');
  });

  it('DEF-011: la ventana se titula como la acción, indica el lote y usa el singular', async () => {
    renderPage();
    await fillAndSubmit('1');
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByRole('heading', { name: 'Confirmar salida por uso clínico' })).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Se descontará 1 unidad de Antiparasitario X del lote L-ANT-001 por uso en la consulta N.º 7 de Luna.');
  });

  it('DEF-012: avisa la falta de existencias antes de pedir la confirmación', async () => {
    vi.mocked(inventoryApi.getProduct).mockResolvedValue(detail([lot('L-ANT-001', 0), lot('L-VENCIDO', 5, 'EXPIRED')]));
    renderPage();
    await fillAndSubmit('1');
    expect(screen.getByText('Unidades de producto insuficiente. Cantidad actual en stock: 0')).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(inventoryApi.registerClinicalUse).not.toHaveBeenCalled();
  });

  it('DEF-013: explica que se usa un solo lote cuando el total alcanza', async () => {
    vi.mocked(inventoryApi.getProduct).mockResolvedValue(detail([lot('L-ANT-001', 14), lot('L-ANT-002', 20)]));
    renderPage();
    await fillAndSubmit('21');
    expect(screen.getByText(
      'Unidades de producto insuficiente en un solo lote. La salida se descuenta de un único lote y ninguno tiene 21 unidades: '
      + 'el lote L-ANT-001, que caduca primero, tiene 14 unidades disponibles (existencias totales: 34).',
    )).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('usa el siguiente lote si el primero no cubre la cantidad', async () => {
    vi.mocked(inventoryApi.getProduct).mockResolvedValue(detail([lot('L-ANT-001', 2), lot('L-ANT-002', 20)]));
    renderPage();
    await fillAndSubmit('3');
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Se descontarán 3 unidades de Antiparasitario X del lote L-ANT-002');
  });

  it('escenario 2: muestra el rechazo por existencias insuficientes y conserva los datos', async () => {
    const message = 'Unidades de producto insuficiente. Cantidad actual en stock: 2';
    vi.mocked(inventoryApi.registerClinicalUse).mockRejectedValue(new ApiError(message, 409));
    renderPage();
    await confirmWith(await fillAndSubmit('3'));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Cantidad utilizada' })).toHaveValue('3');
  });

  it.each(['0', '-1', '2.5', 'abc'])('escenario 3: rechaza la cantidad %s sin enviarla', async (quantity) => {
    renderPage();
    await fillAndSubmit(quantity);
    expect(screen.getByText('La cantidad utilizada debe ser un número entero mayor que cero')).toBeInTheDocument();
    expect(inventoryApi.registerClinicalUse).not.toHaveBeenCalled();
  });

  it('exige la consulta y el producto', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Registrar salida' }));
    expect(screen.getByText('Debe seleccionar una consulta')).toBeInTheDocument();
    expect(screen.getByText('Debe seleccionar un producto')).toBeInTheDocument();
  });

  it('informa cuando no hay consultas o no se pueden cargar', async () => {
    vi.mocked(inventoryApi.listConsultations).mockRejectedValueOnce(new Error('fallo')).mockResolvedValueOnce([]);
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('No hay consultas registradas.')).toBeInTheDocument();
  });
});
