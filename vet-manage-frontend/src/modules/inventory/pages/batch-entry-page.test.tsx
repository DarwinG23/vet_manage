import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastContext } from '../../../common/components/toast-context';
import { inventoryApi } from '../services/inventory-api';
import type { BatchEntryResult, Product } from '../types';
import { BatchEntryPage } from './batch-entry-page';

vi.mock('../services/inventory-api', () => ({
  inventoryApi: { listProducts: vi.fn(), registerBatchEntry: vi.fn() },
}));

const product: Product = {
  id: 'product-1',
  code: 'PR-001',
  name: 'Alimento para perro',
  description: 'Saco de 15 kg',
  unitPrice: '25.50',
  stock: 0,
  minimumStock: null,
  category: { id: 'category-1', name: 'Alimentos' },
  brand: { id: 'brand-1', name: 'Dog Chow' },
  createdAt: '2026-12-09T00:00:00.000Z',
};

const entryResult: BatchEntryResult = {
  batch: {
    id: 'batch-1',
    productId: product.id,
    code: 'L-HU02-001',
    expirationDate: '2027-12-31',
    initialQuantity: 8,
    availableQuantity: 8,
  },
  product: { id: product.id, code: product.code, name: product.name, stock: 8 },
};

const showToast = vi.fn();

function renderPage() {
  return render(
    <MemoryRouter>
      <ToastContext.Provider value={{ showToast, dismissToast: vi.fn(), confirm: vi.fn(async () => true) }}>
        <BatchEntryPage />
      </ToastContext.Provider>
    </MemoryRouter>,
  );
}

describe('BatchEntryPage HU-02 → HU-20 stock refresh', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(inventoryApi.listProducts).mockResolvedValue([product]);
    vi.mocked(inventoryApi.registerBatchEntry).mockResolvedValue(entryResult);
  });

  it('refleja el stock total devuelto por la API tras ingresar ocho unidades', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.selectOptions(await screen.findByRole('combobox', { name: /producto/i }), product.id);
    await user.type(screen.getByLabelText(/Código del lote/), 'L-HU02-001');
    await user.type(screen.getByLabelText(/Fecha de caducidad/), '2027-12-31');
    await user.type(screen.getByLabelText(/Cantidad inicial/), '8');
    await user.click(screen.getByRole('button', { name: 'Registrar entrada' }));

    await waitFor(() => expect(inventoryApi.registerBatchEntry).toHaveBeenCalledWith({
      productId: product.id,
      code: 'L-HU02-001',
      expirationDate: '2027-12-31',
      initialQuantity: 8,
    }));
    expect(await screen.findByText(/Existencias disponibles:/)).toHaveTextContent('8');
    expect(screen.getByRole('option', { name: /Alimento para perro \(Existencias: 8\)/ })).toBeInTheDocument();
    expect(showToast).toHaveBeenCalledWith('Entrada de lote registrada correctamente', 'success');
  });
});
