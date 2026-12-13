import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../../common/components/toast';
import { ApiError } from '../../../infrastructure/api/http-client';
import { AuthContext } from '../../auth/auth-context';
import { inventoryApi } from '../services/inventory-api';
import type { Product, Sale } from '../types';
import { SalesPage } from './sales-page';

vi.mock('../services/inventory-api', () => ({ inventoryApi: {
  listProducts: vi.fn(), listSales: vi.fn(), createSale: vi.fn(),
} }));

const product: Product = {
  id: 'product-1', code: 'PR-1', name: 'Antiparasitario X', unitPrice: '12', stock: 5, sellableStock: 2,
  minimumStock: null, category: { id: 'c-1', name: 'Medicamentos' }, brand: { id: 'b-1', name: 'Prueba' }, createdAt: '2026-12-01',
};
const sale: Sale = {
  id: 'sale-001', total: '80', createdAt: '2026-12-08T16:34:00.000Z', cashier: 'Valentina Ruiz',
  items: [
    { id: 'detail-1', productId: product.id, productName: product.name, batchCode: 'L-001', quantity: 5, unitPrice: '10', subtotal: '50', stockBefore: 5, stockAfter: 0 },
    { id: 'detail-2', productId: product.id, productName: product.name, batchCode: 'L-002', quantity: 3, unitPrice: '10', subtotal: '30', stockBefore: 10, stockAfter: 7 },
  ],
};

function openPage(historyOnly = false) {
  const page = (history: boolean) => <MemoryRouter>
    <AuthContext.Provider value={{ status: 'authenticated', session: null, login: vi.fn(), logout: vi.fn(), hasPermission: () => true }}>
      <ToastProvider><SalesPage historyOnly={history} /></ToastProvider>
    </AuthContext.Provider>
  </MemoryRouter>;
  const view = render(page(historyOnly));
  return { user: userEvent.setup(), openHistory: () => view.rerender(page(true)) };
}

async function fillCart(user: ReturnType<typeof userEvent.setup>, quantity: string) {
  await user.click(await screen.findByRole('button', { name: /Antiparasitario X/ }));
  const input = screen.getByRole('textbox', { name: `Cantidad de ${product.name}` });
  await user.clear(input);
  await user.type(input, quantity);
  return input;
}

describe('SalesPage (HU-08b)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(inventoryApi.listProducts).mockResolvedValue([product]);
    vi.mocked(inventoryApi.listSales).mockResolvedValue([]);
  });

  it('uses sellable rather than physical stock to display availability and reject an oversized cart', async () => {
    vi.mocked(inventoryApi.listProducts).mockResolvedValue([product, { ...product, id: 'p-2', name: 'Solo vencidos', sellableStock: 0 }]);
    const { user } = openPage();
    expect(await screen.findByRole('button', { name: /Antiparasitario X.*2 disponibles/ })).toBeEnabled();
    expect(screen.getByRole('button', { name: /Solo vencidos.*0 disponibles/ })).toBeDisabled();
    const input = await fillCart(user, '4');
    await user.click(screen.getByRole('button', { name: 'Confirmar venta' }));

    expect(screen.getByText('Stock insuficiente: solo hay 2 unidades disponibles de Antiparasitario X')).toBeInTheDocument();
    expect(input).toHaveValue('4');
    expect(inventoryApi.createSale).not.toHaveBeenCalled();
  });

  it.each([
    new ApiError('Stock insuficiente: solo hay 1 unidades disponibles de Antiparasitario X', 400),
    new ApiError('El stock cambió mientras se confirmaba la venta.', 409),
  ])('refreshes after a stock or concurrency rejection and preserves the cart (%s)', async (error) => {
    let rejected = false;
    vi.mocked(inventoryApi.listProducts).mockImplementation(async (search) =>
      search ? [] : [{ ...product, sellableStock: rejected ? 1 : 2 }]);
    vi.mocked(inventoryApi.createSale).mockImplementation(async () => {
      rejected = true;
      throw error;
    });
    const { user } = openPage();
    const input = await fillCart(user, '2');
    await user.type(screen.getByRole('textbox', { name: /Buscar productos/ }), 'z');
    await screen.findByText('No hay productos para mostrar');
    await user.click(screen.getByRole('button', { name: 'Confirmar venta' }));

    expect(await screen.findByText(error.message)).toBeInTheDocument();
    expect(await screen.findByText(/por unidad · 1 disponibles/)).toBeInTheDocument();
    expect(input).toHaveValue('2');
    await screen.findByText('No hay productos para mostrar');
    await user.click(screen.getByRole('button', { name: 'Confirmar venta' }));
    expect(inventoryApi.createSale).toHaveBeenCalledTimes(1);
    expect(inventoryApi.listSales).toHaveBeenCalledTimes(1);
  });

  it('refreshes only availability after success and retains the create response in local history', async () => {
    vi.mocked(inventoryApi.listProducts).mockResolvedValueOnce([{ ...product, sellableStock: 15 }])
      .mockResolvedValueOnce([{ ...product, sellableStock: 6 }]);
    vi.mocked(inventoryApi.createSale).mockResolvedValue(sale);
    const { user, openHistory } = openPage();
    await fillCart(user, '8');
    await user.click(screen.getByRole('button', { name: 'Confirmar venta' }));

    expect(await screen.findByRole('button', { name: /Antiparasitario X.*6 disponibles/ })).toBeEnabled();
    expect(screen.getByText('Tu venta está vacía')).toBeInTheDocument();
    expect(inventoryApi.createSale).toHaveBeenCalledExactlyOnceWith({ items: [{ productId: product.id, quantity: 8 }] });
    openHistory();
    expect(await screen.findByText('Venta SALE-001')).toBeInTheDocument();
    expect(inventoryApi.listSales).toHaveBeenCalledTimes(1);
  });

  it('shows each lot with its recorded price and balances, including zero and legacy nulls', async () => {
    vi.mocked(inventoryApi.listSales).mockResolvedValue([{
      ...sale,
      items: [...sale.items, { ...sale.items[0], id: 'detail-legacy', batchCode: 'L-003', stockBefore: null, stockAfter: null }],
    }]);
    const { user } = openPage(true);
    const article = await screen.findByRole('article');
    const entry = within(article);
    expect(article).toHaveTextContent('Cajero: Valentina Ruiz');
    const formattedDate = new Date(sale.createdAt).toLocaleString('es-EC').replace(/\s+/g, ' ');
    expect(entry.getByText(formattedDate)).toHaveAttribute('datetime', sale.createdAt);
    expect(entry.getByText('$80.00')).toBeInTheDocument();
    await user.click(entry.getByText('Ver detalle'));
    const rows = entry.getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('5 × $10.00 · lote L-001 · Saldo anterior: 5 · Saldo posterior: 0');
    expect(rows[1]).toHaveTextContent('3 × $10.00 · lote L-002 · Saldo anterior: 10 · Saldo posterior: 7');
    expect(rows[2]).toHaveTextContent('lote L-003 · Saldo anterior: No disponible · Saldo posterior: No disponible');
  });
});
