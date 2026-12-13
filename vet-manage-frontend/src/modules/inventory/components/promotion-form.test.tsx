import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Product, ProductBatch, ProductDetail, PromotionDraft } from '../types';
import { PromotionForm } from './promotion-form';

const product: Product = {
  id: 'product-1', code: 'PR-001', name: 'Alimento para perro', description: null,
  unitPrice: '20.00', stock: 10, minimumStock: null,
  category: { id: 'category-1', name: 'Alimentos' }, brand: { id: 'brand-1', name: 'Marca' },
  createdAt: '2026-01-01T00:00:00.000Z',
};

const batch: ProductBatch = {
  id: 'batch-1', code: 'L-001', expirationDate: '2026-11-30', availableQuantity: 10,
  expirationStatus: 'NOT_EXPIRED',
};

const detail: ProductDetail = { ...product, updatedAt: product.createdAt, batches: [batch] };

function renderForm(overrides: Partial<React.ComponentProps<typeof PromotionForm>> = {}) {
  const onSubmit = vi.fn<(draft: PromotionDraft) => Promise<void>>(async () => undefined);
  const onProductChange = vi.fn();
  const onBatchChange = vi.fn();
  const onRetryProducts = vi.fn();
  const onRetryProduct = vi.fn();
  render(
    <PromotionForm
      products={[product]}
      productsState="ready"
      selectedProductId={product.id}
      selectedProduct={detail}
      productState="ready"
      selectedBatchId={batch.id}
      selectedBatch={batch}
      onProductChange={onProductChange}
      onBatchChange={onBatchChange}
      onRetryProducts={onRetryProducts}
      onRetryProduct={onRetryProduct}
      onSubmit={onSubmit}
      {...overrides}
    />,
  );
  return { onSubmit, onProductChange, onBatchChange, onRetryProducts, onRetryProduct };
}

function setDates(startDate = '2026-11-01', endDate = '2026-11-20') {
  fireEvent.change(screen.getByLabelText('Fecha de inicio'), { target: { value: startDate } });
  fireEvent.change(screen.getByLabelText('Fecha de finalización'), { target: { value: endDate } });
}

function submitForm() {
  fireEvent.submit(screen.getByRole('form', { name: 'Configurar promoción' }));
}

describe('PromotionForm HU-13', () => {
  it('muestra información de solo lectura y registra el contrato del escenario 1', async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderForm();
    expect(screen.getByText('PR-001')).toBeInTheDocument();
    expect(screen.getByText('Alimento para perro')).toBeInTheDocument();
    expect(screen.getByText('L-001')).toBeInTheDocument();
    expect(screen.getByText('$20.00')).toBeInTheDocument();
    expect(screen.getByText('2026-11-30')).toBeInTheDocument();
    expect(screen.getByText('10')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Porcentaje de descuento'), { target: { value: '10' } });
    setDates();
    await user.click(screen.getByRole('button', { name: 'Guardar promoción' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({
      batchId: 'batch-1', percentage: '10', startDate: '2026-11-01', endDate: '2026-11-20',
    }));
    const sent = onSubmit.mock.calls[0][0] as Record<string, unknown>;
    expect(sent).not.toHaveProperty('promotionalPrice');
    expect(sent).not.toHaveProperty('unitPrice');
    expect(sent).not.toHaveProperty('productId');
  });

  it.each(['0', '100', '-5', '105'])(
    'escenario 2: impide enviar %s %% y muestra el mensaje oficial',
    async (percentage) => {
      const { onSubmit } = renderForm();
      fireEvent.change(screen.getByLabelText('Porcentaje de descuento'), { target: { value: percentage } });
      setDates();
      submitForm();

      expect(await screen.findByText('El descuento debe ser mayor que 0 % y menor que 100 %')).toBeInTheDocument();
      expect(onSubmit).not.toHaveBeenCalled();
    },
  );

  it('escenario 3: muestra el error de fecha final posterior a la caducidad', async () => {
    const { onSubmit } = renderForm();
    fireEvent.change(screen.getByLabelText('Porcentaje de descuento'), { target: { value: '10' } });
    setDates('2026-11-20', '2026-12-01');
    submitForm();

    expect(await screen.findByText('La promoción no puede finalizar después de la fecha de caducidad del lote')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('escenario 4: muestra el error de período inverso', async () => {
    const { onSubmit } = renderForm();
    fireEvent.change(screen.getByLabelText('Porcentaje de descuento'), { target: { value: '10' } });
    setDates('2026-11-20', '2026-11-15');
    submitForm();

    expect(await screen.findByText('La fecha de finalización no puede ser anterior a la fecha de inicio')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it.each([
    ['escenario 5', 409, 'El lote ya tiene una promoción registrada para ese período'],
    ['escenario 7', 400, 'No se pueden configurar promociones para lotes caducados'],
    ['escenario 8', 400, 'Solo se permiten promociones para lotes que caducan dentro de los próximos 30 días'],
    ['escenario 9', 400, 'No se pueden configurar promociones para lotes sin existencias disponibles'],
  ])('muestra sin alterarlo el error del servidor del %s', async (_scenario, status, message) => {
    const onSubmit = vi.fn(async () => {
      throw Object.assign(new Error(message), { status, errors: [] });
    });
    renderForm({ onSubmit });
    fireEvent.change(screen.getByLabelText('Porcentaje de descuento'), { target: { value: '10' } });
    setDates();
    await userEvent.click(screen.getByRole('button', { name: 'Guardar promoción' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(onSubmit).toHaveBeenCalledWith({
      batchId: 'batch-1', percentage: '10', startDate: '2026-11-01', endDate: '2026-11-20',
    });
  });

  it('escenario 6: indica campos obligatorios sin borrar valores ya ingresados', async () => {
    const { onSubmit } = renderForm({ selectedBatchId: '', selectedBatch: null });
    fireEvent.change(screen.getByLabelText('Porcentaje de descuento'), { target: { value: '10' } });
    setDates();
    submitForm();

      expect(await screen.findByText('Debe seleccionar un lote')).toBeInTheDocument();
    expect(screen.getByLabelText('Porcentaje de descuento')).toHaveValue(10);
    expect(screen.getByLabelText('Fecha de inicio')).toHaveValue('2026-11-01');
    expect(screen.getByLabelText('Fecha de finalización')).toHaveValue('2026-11-20');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it.each([
    [401, 'Tu sesión expiró. Inicia sesión nuevamente para continuar.'],
    [403, 'No tiene permisos para realizar esta acción'],
  ])('muestra el error HTTP %s de forma comprensible', async (status, message) => {
    const onSubmit = vi.fn(async () => {
      throw Object.assign(new Error(String(message)), { status, errors: [] });
    });
    renderForm({ onSubmit });
    fireEvent.change(screen.getByLabelText('Porcentaje de descuento'), { target: { value: '10' } });
    setDates();
    submitForm();
    expect(await screen.findByRole('alert')).toHaveTextContent(String(message));
  });

  it('conserva datos y evita dobles envíos mientras espera al servidor', async () => {
    let resolveSubmit!: () => void;
    const onSubmit = vi.fn(() => new Promise<void>((resolve) => { resolveSubmit = resolve; }));
    renderForm({ onSubmit });
    fireEvent.change(screen.getByLabelText('Porcentaje de descuento'), { target: { value: '10' } });
    setDates();

    submitForm();
    submitForm();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Guardando promoción…' })).toBeDisabled();
    await act(async () => resolveSubmit());
    expect(screen.getByLabelText('Porcentaje de descuento')).toHaveValue(null);
    expect(screen.getByLabelText('Fecha de inicio')).toHaveValue('');
  });

  it('permite solicitar productos, cambiar el producto y reintentar una carga', async () => {
    const user = userEvent.setup();
    const { onProductChange, onBatchChange, onRetryProducts, onRetryProduct } = renderForm({
      productsState: 'error',
      productState: 'error',
      productLoadError: 'No se encontró el lote indicado. Selecciona otro lote.',
    });
    expect(screen.getByText('No se encontró el lote indicado. Selecciona otro lote.')).toBeInTheDocument();
    expect(screen.getByText('No se pudieron cargar los productos.')).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Reintentar' })[0]);
    expect(onRetryProducts).toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Producto'), { target: { value: 'product-1' } });
    fireEvent.change(screen.getByLabelText('Lote'), { target: { value: 'batch-1' } });
    expect(onProductChange).toHaveBeenCalledWith('product-1');
    expect(onBatchChange).toHaveBeenCalledWith('batch-1');
    await user.click(screen.getAllByRole('button', { name: 'Reintentar' })[1]);
    expect(onRetryProduct).toHaveBeenCalled();
  });
});
