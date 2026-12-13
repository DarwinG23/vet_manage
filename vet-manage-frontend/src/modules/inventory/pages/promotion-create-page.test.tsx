import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastContext } from '../../../common/components/toast-context';
import { AuthContext } from '../../auth/auth-context';
import { RequirePermission } from '../../auth/components/require-permission';
import { inventoryApi } from '../services/inventory-api';
import type { BatchDetail, Product, ProductDetail, Promotion } from '../types';
import { PromotionCreatePage } from './promotion-create-page';

vi.mock('../services/inventory-api', () => ({
  inventoryApi: {
    listProducts: vi.fn(),
    getProduct: vi.fn(),
    getBatch: vi.fn(),
    createPromotion: vi.fn(),
    listBatchPromotions: vi.fn(),
  },
}));

const product: Product = {
  id: 'product-1', code: 'PR-001', name: 'Alimento para perro', description: null,
  unitPrice: '20.00', stock: 20, minimumStock: null,
  category: { id: 'category-1', name: 'Alimentos' }, brand: { id: 'brand-1', name: 'Marca' },
  createdAt: '2026-01-01T00:00:00.000Z',
};

const secondProduct: Product = {
  ...product, id: 'product-2', code: 'PR-002', name: 'Alimento para gato', unitPrice: '15.00',
};

const batch = { id: 'batch-1', code: 'L-001', expirationDate: '2026-11-30', availableQuantity: 10, expirationStatus: 'NOT_EXPIRED' as const };
const secondBatch = { id: 'batch-2', code: 'L-002', expirationDate: '2026-12-08', availableQuantity: 10, expirationStatus: 'NOT_EXPIRED' as const };

const productDetail: ProductDetail = { ...product, updatedAt: product.createdAt, batches: [batch] };
const secondProductDetail: ProductDetail = { ...secondProduct, updatedAt: secondProduct.createdAt, batches: [secondBatch] };
const batchDetail: BatchDetail = {
  id: batch.id, productId: product.id, code: batch.code, expirationDate: batch.expirationDate,
  initialQuantity: 10, availableQuantity: batch.availableQuantity,
  product: { id: product.id, code: product.code, name: product.name, stock: product.stock },
};
const successPromotion: Promotion = {
  id: 'promotion-1', batchId: batch.id, percentage: '10', startDate: '2026-11-01',
  endDate: '2026-11-20', promotionalPrice: '18.00',
};

const showToast = vi.fn();

function renderPage({
  initialPath = '/inventory/promotions/new',
  permissions = ['inventory:configure-promotions', 'inventory:read'],
}: { initialPath?: string; permissions?: string[] } = {}) {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <ToastContext.Provider value={{ showToast, dismissToast: vi.fn(), confirm: vi.fn(async () => true) }}>
        <AuthContext.Provider value={{
          status: 'authenticated', session: null, login: vi.fn(), logout: vi.fn(),
          hasPermission: (permission) => permissions.includes(permission),
        }}>
          <Routes>
            <Route
              path="/inventory/promotions/new"
              element={(
                <RequirePermission permission="inventory:configure-promotions">
                  <PromotionCreatePage />
                </RequirePermission>
              )}
            />
          </Routes>
        </AuthContext.Provider>
      </ToastContext.Provider>
    </MemoryRouter>,
  );
}

async function chooseBatch(user: ReturnType<typeof userEvent.setup>, productId = product.id, batchId = batch.id) {
  await screen.findByRole('option', { name: new RegExp(productId === product.id ? 'PR-001' : 'PR-002') });
  await user.selectOptions(screen.getByLabelText('Producto'), productId);
  await screen.findByRole('option', { name: new RegExp(batchId === batch.id ? 'L-001' : 'L-002') });
  await user.selectOptions(screen.getByLabelText('Lote'), batchId);
}

function fillPromotion(startDate = '2026-11-01', endDate = '2026-11-20', percentage = '10') {
  fireEvent.change(screen.getByLabelText('Porcentaje de descuento'), { target: { value: percentage } });
  fireEvent.change(screen.getByLabelText('Fecha de inicio'), { target: { value: startDate } });
  fireEvent.change(screen.getByLabelText('Fecha de finalización'), { target: { value: endDate } });
}

describe('PromotionCreatePage HU-13', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(inventoryApi.listProducts).mockResolvedValue([product, secondProduct]);
    vi.mocked(inventoryApi.getProduct).mockImplementation(async (id) => id === product.id ? productDetail : secondProductDetail);
    vi.mocked(inventoryApi.getBatch).mockResolvedValue(batchDetail);
    vi.mocked(inventoryApi.createPromotion).mockResolvedValue(successPromotion);
    vi.mocked(inventoryApi.listBatchPromotions).mockResolvedValue([]);
  });

  it('escenario 1: registra con el backend y muestra exactamente la confirmación', async () => {
    const user = userEvent.setup();
    renderPage();
    await chooseBatch(user);
    expect(await screen.findByText('$20.00')).toBeInTheDocument();
    fillPromotion();
    await user.click(screen.getByRole('button', { name: 'Guardar promoción' }));

    await waitFor(() => expect(inventoryApi.createPromotion).toHaveBeenCalledWith({
      batchId: 'batch-1', percentage: '10', startDate: '2026-11-01', endDate: '2026-11-20',
    }));
    expect(showToast).toHaveBeenCalledWith('Promoción registrada correctamente', 'success');
    await waitFor(() => expect(inventoryApi.listBatchPromotions).toHaveBeenCalledTimes(2));
    expect(inventoryApi.listBatchPromotions).toHaveBeenCalledWith('batch-1');
  });

  it('permite seleccionar producto y lote y limpia el lote al cambiar de producto', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByRole('option', { name: /PR-001/ });
    await user.selectOptions(screen.getByLabelText('Producto'), product.id);
    expect(await screen.findByRole('option', { name: /L-001/ })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Lote'), batch.id);
    expect(await screen.findByText('Alimento para perro')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Producto'), secondProduct.id);
    expect(screen.getByLabelText('Lote')).toHaveValue('');
    expect(screen.queryByText('$20.00')).not.toBeInTheDocument();
    expect(await screen.findByRole('option', { name: /L-002/ })).toBeInTheDocument();
    expect(inventoryApi.getProduct).toHaveBeenNthCalledWith(1, product.id);
    expect(inventoryApi.getProduct).toHaveBeenNthCalledWith(2, secondProduct.id);
  });

  it('carga el producto y lote preseleccionados desde batchId de la URL', async () => {
    renderPage({ initialPath: '/inventory/promotions/new?batchId=batch-1' });

    expect(await screen.findByText('$20.00')).toBeInTheDocument();
    expect(screen.getByLabelText('Producto')).toHaveValue(product.id);
    expect(screen.getByLabelText('Lote')).toHaveValue(batch.id);
    expect(inventoryApi.getBatch).toHaveBeenCalledWith(batch.id);
    expect(inventoryApi.getProduct).toHaveBeenCalledWith(product.id);
  });

  it('informa lote preseleccionado inexistente y permite reintentar', async () => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.getBatch)
      .mockRejectedValueOnce(Object.assign(new Error('Lote no encontrado'), { status: 404 }))
      .mockResolvedValueOnce(batchDetail);
    renderPage({ initialPath: '/inventory/promotions/new?batchId=missing-batch' });

    expect(await screen.findByRole('alert')).toHaveTextContent('No se encontró el lote indicado');
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('$20.00')).toBeInTheDocument();
    expect(inventoryApi.getBatch).toHaveBeenCalledTimes(2);
  });

  it('muestra error de conexión de productos y permite reintentar', async () => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.listProducts)
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce([product, secondProduct]);
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudieron cargar los productos');
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('option', { name: /PR-001/ })).toBeInTheDocument();
    expect(inventoryApi.listProducts).toHaveBeenCalledTimes(2);
  });

  it('muestra un error legible si se pierde la conexión al guardar', async () => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.createPromotion).mockRejectedValue(new TypeError('Failed to fetch'));
    renderPage();
    await chooseBatch(user);
    fillPromotion();
    await user.click(screen.getByRole('button', { name: 'Guardar promoción' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo conectar con el servidor. Comprueba tu conexión e inténtalo de nuevo.');
    expect(screen.getByLabelText('Porcentaje de descuento')).toHaveValue(10);
  });

  it('permite reintentar el detalle del producto después de un error', async () => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.getProduct)
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(productDetail);
    renderPage();
    await screen.findByRole('option', { name: /PR-001/ });
    await user.selectOptions(screen.getByLabelText('Producto'), product.id);

    expect(await screen.findByText('No se pudo conectar con el servidor. Comprueba tu conexión e inténtalo de nuevo.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('option', { name: /L-001/ })).toBeInTheDocument();
    expect(inventoryApi.getProduct).toHaveBeenCalledTimes(2);
  });

  it('ignora el detalle antiguo cuando se cambia de producto durante la carga', async () => {
    const user = userEvent.setup();
    let resolveFirst!: (loaded: ProductDetail) => void;
    let resolveSecond!: (loaded: ProductDetail) => void;
    vi.mocked(inventoryApi.getProduct)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveSecond = resolve; }));
    renderPage();
    await screen.findByRole('option', { name: /PR-001/ });
    const productSelect = screen.getByLabelText('Producto');

    await user.selectOptions(productSelect, product.id);
    await user.selectOptions(productSelect, secondProduct.id);
    await act(async () => resolveSecond(secondProductDetail));
    await user.selectOptions(screen.getByLabelText('Lote'), secondBatch.id);
    expect(await screen.findByText('Alimento para gato')).toBeInTheDocument();

    await act(async () => resolveFirst(productDetail));
    expect(screen.getByLabelText('Producto')).toHaveValue(secondProduct.id);
    expect(screen.getByLabelText('Lote')).toHaveValue(secondBatch.id);
    expect(screen.getByText('Alimento para gato')).toBeInTheDocument();
    expect(screen.queryByText('Alimento para perro')).not.toBeInTheDocument();
  });

  it('ignora promociones consultadas para un lote anterior después de cambiar de lote', async () => {
    const user = userEvent.setup();
    let resolveOld!: (loaded: Promotion[]) => void;
    vi.mocked(inventoryApi.listBatchPromotions)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }))
      .mockResolvedValueOnce([{
        id: 'promotion-2', batchId: secondBatch.id, percentage: '15', startDate: '2026-11-01',
        endDate: '2026-11-20', promotionalPrice: '12.75',
      }]);
    renderPage();
    await chooseBatch(user);
    await waitFor(() => expect(inventoryApi.listBatchPromotions).toHaveBeenCalledWith(batch.id));

    await user.selectOptions(screen.getByLabelText('Producto'), secondProduct.id);
    await user.selectOptions(await screen.findByLabelText('Lote'), secondBatch.id);
    const history = await screen.findByRole('table', { name: 'Promociones registradas para el lote' });
    await waitFor(() => expect(history).toHaveTextContent('15 %'));
    await act(async () => resolveOld([successPromotion]));

    expect(history).toHaveTextContent('12.75');
    expect(history).not.toHaveTextContent('10 %');
    expect(screen.queryByText('10 %')).not.toBeInTheDocument();
  });

  it.each([
    ['escenario 5', { id: 'product-1', code: 'PR-001', name: 'Alimento para perro' }, batch, '2026-11-01', '2026-11-20', 'El lote ya tiene una promoción registrada para ese período'],
    ['escenario 7', product, { ...batch, id: 'batch-expired', code: 'L-002', expirationDate: '2026-10-31', availableQuantity: 5, expirationStatus: 'EXPIRED' as const }, '2026-10-10', '2026-10-20', 'No se pueden configurar promociones para lotes caducados'],
    ['escenario 8', product, { ...batch, id: 'batch-31', code: 'L-003', expirationDate: '2026-12-08', availableQuantity: 10 }, '2026-11-07', '2026-11-30', 'Solo se permiten promociones para lotes que caducan dentro de los próximos 30 días'],
    ['escenario 9', product, { ...batch, id: 'batch-empty', code: 'L-004', expirationDate: '2026-11-20', availableQuantity: 0 }, '2026-11-07', '2026-11-15', 'No se pueden configurar promociones para lotes sin existencias disponibles'],
  ])('envía la configuración y muestra la respuesta autoritativa del backend (%s)', async (_scenario, productForCase, batchForCase, startDate, endDate, message) => {
    const user = userEvent.setup();
    const details = { ...productDetail, ...productForCase, batches: [batchForCase] } as ProductDetail;
    vi.mocked(inventoryApi.listProducts).mockResolvedValue([details]);
    vi.mocked(inventoryApi.getProduct).mockResolvedValue(details);
    vi.mocked(inventoryApi.createPromotion).mockRejectedValue(Object.assign(new Error(String(message)), { status: 400, errors: [] }));
    renderPage();
    await screen.findByRole('option', { name: /PR-001/ });
    await user.selectOptions(screen.getByLabelText('Producto'), details.id);
    await user.selectOptions(await screen.findByLabelText('Lote'), batchForCase.id);
    fillPromotion(String(startDate), String(endDate));
    await user.click(screen.getByRole('button', { name: 'Guardar promoción' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(String(message));
    expect(inventoryApi.createPromotion).toHaveBeenCalledWith({
      batchId: batchForCase.id, percentage: '10', startDate, endDate,
    });
    expect(screen.getByLabelText('Porcentaje de descuento')).toHaveValue(10);
  });

  it('consulta períodos solo con inventory:read y los muestra como fechas YYYY-MM-DD', async () => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.listBatchPromotions).mockResolvedValue([successPromotion]);
    renderPage();
    await chooseBatch(user);

    expect(await screen.findByRole('table', { name: 'Promociones registradas para el lote' })).toBeInTheDocument();
    expect(screen.getByText('2026-11-01')).toBeInTheDocument();
    expect(screen.getByText('2026-11-20')).toBeInTheDocument();
    expect(inventoryApi.listBatchPromotions).toHaveBeenCalledWith(batch.id);
  });

  it('no reutiliza inventory:configure-promotions para consultar promociones', async () => {
    const user = userEvent.setup();
    renderPage({ permissions: ['inventory:configure-promotions'] });
    await chooseBatch(user);

    expect(inventoryApi.listBatchPromotions).not.toHaveBeenCalled();
    expect(screen.queryByRole('heading', { name: 'Promociones registradas' })).not.toBeInTheDocument();
  });

  it('muestra y permite reintentar un error 403 de consulta cuando el permiso local está concedido', async () => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.listBatchPromotions)
      .mockRejectedValueOnce(Object.assign(new Error('No tiene permisos para realizar esta acción'), { status: 403 }))
      .mockResolvedValueOnce([]);
    renderPage();
    await chooseBatch(user);

    expect(await screen.findByRole('alert')).toHaveTextContent('No tiene permisos para realizar esta acción');
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Este lote no tiene promociones registradas.')).toBeInTheDocument();
  });

  it('protege la ruta para usuarios sin inventory:configure-promotions', () => {
    renderPage({ permissions: ['inventory:read'] });

    expect(screen.getByRole('alert')).toHaveTextContent('No tiene permisos para realizar esta acción');
    expect(inventoryApi.listProducts).not.toHaveBeenCalled();
    expect(inventoryApi.getProduct).not.toHaveBeenCalled();
  });
});
