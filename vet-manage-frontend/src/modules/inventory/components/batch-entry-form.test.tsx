import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { BatchEntryForm } from './batch-entry-form';
import type { BatchEntryDraft, Product } from '../types';
import { BATCH_ENTRY_MESSAGES as M, getFirstAllowedExpirationDate, getLocalTodayString } from '../schemas/batch-entry';

const products: Product[] = [{
  id: 'p-1', code: 'PR-001', name: 'Alimento para perro', description: null, unitPrice: '25.50', stock: 10, minimumStock: null,
  category: { id: 'c-1', name: 'Alimentos' }, brand: { id: 'b-1', name: 'Dog Chow' }, createdAt: '2026-11-19',
}];

type Values = { product?: boolean; code?: string; date?: string; quantity?: string };

function setup(onSubmit = vi.fn<(draft: BatchEntryDraft) => Promise<void>>(async () => undefined)) {
  render(<MemoryRouter><BatchEntryForm products={products} onSubmit={onSubmit} /></MemoryRouter>);
  return onSubmit;
}

async function fill({ product = true, code = 'L-2026-001', date = getFirstAllowedExpirationDate(), quantity = '50' }: Values = {}) {
  if (product) await userEvent.selectOptions(screen.getByLabelText(/producto/i), 'p-1');
  if (code) await userEvent.type(screen.getByLabelText(/código del lote/i), code);
  if (date) fireEvent.change(screen.getByLabelText(/fecha de caducidad/i), { target: { value: date } });
  if (quantity) await userEvent.type(screen.getByLabelText(/cantidad inicial/i), quantity);
  await userEvent.click(screen.getByRole('button', { name: /registrar entrada/i }));
}

describe('BatchEntryForm (HU-02)', () => {
  it('escenario 1: envía la entrada completa con la cantidad como entero', async () => {
    const onSubmit = setup();
    await fill();

    expect(onSubmit).toHaveBeenCalledWith({ productId: 'p-1', code: 'L-2026-001', expirationDate: getFirstAllowedExpirationDate(), initialQuantity: 50 });
  });

  it('muestra las existencias actuales de cada producto en el selector', () => {
    setup();
    expect(screen.getByRole('option', { name: /Alimento para perro \(Existencias: 10\)/ })).toBeInTheDocument();
  });

  it('configura el calendario desde mañana y muestra errores distintos para hoy y fechas vencidas', async () => {
    const onSubmit = setup();
    const date = screen.getByLabelText(/fecha de caducidad/i);
    const today = getLocalTodayString();
    const yesterdayValue = new Date(`${today}T00:00:00.000Z`);
    yesterdayValue.setUTCDate(yesterdayValue.getUTCDate() - 1);
    const yesterday = yesterdayValue.toISOString().slice(0, 10);

    expect(date).toHaveAttribute('min', getFirstAllowedExpirationDate());

    await fill({ date: today });
    expect(await screen.findByText(M.expirationToday)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    await userEvent.clear(screen.getByLabelText(/fecha de caducidad/i));
    fireEvent.change(screen.getByLabelText(/fecha de caducidad/i), { target: { value: yesterday } });
    await userEvent.click(screen.getByRole('button', { name: /registrar entrada/i }));
    expect(await screen.findByText(M.expirationExpired)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('permite corregir una fecha inválida y registrar la entrada sin perder los demás campos', async () => {
    const onSubmit = setup();
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayText = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;
    await fill({ date: yesterdayText });
    expect(await screen.findByText(M.expirationExpired)).toBeInTheDocument();
    expect(screen.getByLabelText(/código del lote/i)).toHaveValue('L-2026-001');
    expect(screen.getByLabelText(/cantidad inicial/i)).toHaveValue('50');

    fireEvent.change(screen.getByLabelText(/fecha de caducidad/i), { target: { value: getFirstAllowedExpirationDate() } });
    await userEvent.click(screen.getByRole('button', { name: /registrar entrada/i }));

    expect(onSubmit).toHaveBeenCalledWith({
      productId: 'p-1',
      code: 'L-2026-001',
      expirationDate: getFirstAllowedExpirationDate(),
      initialQuantity: 50,
    });
    expect(screen.queryByText(M.expirationExpired)).not.toBeInTheDocument();
  });

  it.each([
    ['escenario 2: sin producto', { product: false }, 'Debe seleccionar un producto'],
    ['escenario 3: sin código de lote', { code: '' }, 'Debe ingresar el código del lote'],
    ['escenario 4: sin fecha de caducidad', { date: '' }, 'Debe ingresar la fecha de caducidad'],
    ['escenario 5: sin cantidad inicial', { quantity: '' }, 'Debe ingresar la cantidad inicial'],
    ['escenario 6: cantidad cero', { quantity: '0' }, 'La cantidad inicial debe ser mayor que cero'],
    ['escenario 7: cantidad negativa', { quantity: '-5' }, 'La cantidad inicial debe ser mayor que cero'],
    ['escenario 8: cantidad decimal', { quantity: '2.5' }, 'La cantidad inicial debe ser un número entero mayor que cero'],
    ['escenario 8: cantidad con letras', { quantity: 'abc' }, 'La cantidad inicial debe ser un número entero mayor que cero'],
  ])('%s: no envía y muestra el mensaje', async (_name, values: Values, message) => {
    const onSubmit = setup();
    await fill(values);

    expect(screen.getByText(message)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('muestra junto al campo el error devuelto por la API', async () => {
    const onSubmit = setup(vi.fn(async () => {
      throw Object.assign(new Error('El producto seleccionado no existe'), { errors: [] });
    }));
    await fill();

    expect(onSubmit).toHaveBeenCalled();
    expect(await screen.findByText('El producto seleccionado no existe')).toBeInTheDocument();
  });
});
