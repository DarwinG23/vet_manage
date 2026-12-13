import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext } from '../../auth/auth-context';
import type { AuthContextValue } from '../../auth/auth-context';
import { ToastContext } from '../../../common/components/toast-context';
import type { InventoryCategory } from '../types';
import { inventoryApi } from '../services/inventory-api';
import { CATEGORY_VAT_MESSAGES } from '../schemas/category-vat';
import { CatalogPage } from './catalog-page';

vi.mock('../services/inventory-api', () => ({
  inventoryApi: {
    listCategories: vi.fn(),
    listBrands: vi.fn(),
    createCategory: vi.fn(),
    updateCategory: vi.fn(),
    createBrand: vi.fn(),
    updateBrand: vi.fn(),
    updateCategoryVat: vi.fn(),
  },
}));

const categories: InventoryCategory[] = [
  { id: 'category-1', name: 'Accesorios', description: 'Cuidado y paseo', vatRate: '12.5' },
  { id: 'category-2', name: 'Alimentos', vatRate: '0' },
  { id: 'category-3', name: 'Medicamentos', vatRate: null },
];

const session = {
  mustChangePassword: false,
  user: { id: 'user-1', firstName: 'Ana', lastName: 'Admin', email: 'ana@example.test', roles: [], permissions: [] },
};

function renderCatalogPage(
  hasPermission: AuthContextValue['hasPermission'] = (permission) =>
    permission === 'inventory:read' || permission === 'inventory:configure-vat',
  type: 'category' | 'brand' = 'category',
) {
  const showToast = vi.fn();
  const auth: AuthContextValue = {
    status: 'authenticated',
    session,
    login: vi.fn(async () => session),
    logout: vi.fn(async () => undefined),
    hasPermission,
  };

  const view = render(
    <AuthContext.Provider value={auth}>
      <ToastContext.Provider value={{ showToast, dismissToast: vi.fn(), confirm: vi.fn(async () => true) }}>
        <CatalogPage type={type} />
      </ToastContext.Provider>
    </AuthContext.Provider>,
  );

  return { showToast, ...view };
}

describe('CatalogPage category VAT (HU-23)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(inventoryApi.listCategories).mockResolvedValue(categories);
    vi.mocked(inventoryApi.listBrands).mockResolvedValue([{ id: 'brand-1', name: 'Kong' }]);
    vi.mocked(inventoryApi.updateCategoryVat).mockImplementation(async (id, vatRate) => {
      const current = categories.find((category) => category.id === id);
      if (!current) throw new Error('Categoría no encontrada');
      return { ...current, vatRate };
    });
  });

  it('shows configured rates, zero and an unconfigured category distinctly', async () => {
    renderCatalogPage();

    expect(await screen.findByText('12.5 %')).toBeInTheDocument();
    expect(screen.getByText('0 %')).toBeInTheDocument();
    expect(screen.getByText('Sin configurar')).toBeInTheDocument();
  });

  it('shows the IVA editor only with inventory:configure-vat, independently of category management', async () => {
    const { unmount } = renderCatalogPage((permission) => permission === 'inventory:read' || permission === 'inventory:configure-vat');

    expect(await screen.findByRole('button', { name: 'Editar IVA de Accesorios' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Editar categoría Accesorios' })).not.toBeInTheDocument();

    unmount();
    renderCatalogPage((permission) => permission === 'inventory:read' || permission === 'inventory:manage-categories');
    expect(await screen.findByText('12.5 %')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Editar IVA de Accesorios' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Editar categoría Accesorios' })).toBeInTheDocument();
  });

  it('saves the decimal string using the category UUID and changes the displayed value only after success', async () => {
    let completeRequest!: (category: InventoryCategory) => void;
    vi.mocked(inventoryApi.updateCategoryVat).mockReturnValue(new Promise((resolve) => {
      completeRequest = resolve;
    }));
    const { showToast } = renderCatalogPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Editar IVA de Accesorios' }));
    const input = screen.getByRole('textbox', { name: 'Nuevo IVA de Accesorios' });
    await userEvent.clear(input);
    await userEvent.type(input, '15.25');
    const saveButton = screen.getByRole('button', { name: 'Guardar IVA de Accesorios' });
    await userEvent.click(saveButton);

    expect(inventoryApi.updateCategoryVat).toHaveBeenCalledWith('category-1', '15.25');
    expect(await screen.findByText(/IVA vigente:/)).toBeInTheDocument();
    expect(screen.getByText('12.5 %')).toBeInTheDocument();
    expect(saveButton).toBeDisabled();

    await act(async () => completeRequest({ ...categories[0], vatRate: '15.25' }));

    expect(await screen.findByText('15.25 %')).toBeInTheDocument();
    expect(showToast).toHaveBeenCalledWith('IVA actualizado correctamente', 'success');
  });

  it.each([
    ['', CATEGORY_VAT_MESSAGES.required],
    ['-5', CATEGORY_VAT_MESSAGES.negative],
    ['100.01', CATEGORY_VAT_MESSAGES.overMaximum],
    ['101', CATEGORY_VAT_MESSAGES.overMaximum],
    ['15.000', CATEGORY_VAT_MESSAGES.precision],
    ['15.9999', CATEGORY_VAT_MESSAGES.precision],
    ['letras', CATEGORY_VAT_MESSAGES.invalidCharacters],
    ['15..5', CATEGORY_VAT_MESSAGES.invalidCharacters],
    ['15,25', CATEGORY_VAT_MESSAGES.invalidCharacters],
  ])('rejects pasted VAT %s, preserves the last valid value and does not save', async (value, message) => {
    const user = userEvent.setup();
    renderCatalogPage();
    await user.click(await screen.findByRole('button', { name: 'Editar IVA de Accesorios' }));
    const input = screen.getByRole('textbox', { name: 'Nuevo IVA de Accesorios' }) as HTMLInputElement;

    if (value === '') {
      await user.clear(input);
    } else {
      await user.click(input);
      input.setSelectionRange(0, input.value.length);
      await user.paste(value);
      expect(input).toHaveValue('12.5');
      expect(await screen.findByRole('alert')).toHaveTextContent(message);
    }
    await user.click(screen.getByRole('button', { name: 'Guardar IVA de Accesorios' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(inventoryApi.updateCategoryVat).not.toHaveBeenCalled();
    expect(screen.getByText(/IVA vigente:/)).toBeInTheDocument();
    expect(screen.getByText('12.5 %')).toBeInTheDocument();
  });

  it('clears the input error after a valid paste and saves the exact decimal value', async () => {
    const user = userEvent.setup();
    const { showToast } = renderCatalogPage();
    await user.click(await screen.findByRole('button', { name: 'Editar IVA de Accesorios' }));
    const input = screen.getByRole('textbox', { name: 'Nuevo IVA de Accesorios' }) as HTMLInputElement;

    await user.click(input);
    input.setSelectionRange(0, input.value.length);
    await user.paste('15.000');
    expect(input).toHaveValue('12.5');
    expect(await screen.findByRole('alert')).toHaveTextContent(CATEGORY_VAT_MESSAGES.precision);
    await user.click(screen.getByRole('button', { name: 'Guardar IVA de Accesorios' }));
    expect(inventoryApi.updateCategoryVat).not.toHaveBeenCalled();

    await user.click(input);
    input.setSelectionRange(0, input.value.length);
    await user.paste('15.25');
    expect(input).toHaveValue('15.25');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Guardar IVA de Accesorios' }));

    await waitFor(() => expect(inventoryApi.updateCategoryVat).toHaveBeenCalledWith('category-1', '15.25'));
    expect(showToast).toHaveBeenCalledWith('IVA actualizado correctamente', 'success');
  });

  it('allows backspace correction after rejecting a third decimal digit', async () => {
    const user = userEvent.setup();
    renderCatalogPage();
    await user.click(await screen.findByRole('button', { name: 'Editar IVA de Accesorios' }));
    const input = screen.getByRole('textbox', { name: 'Nuevo IVA de Accesorios' });
    await user.clear(input);
    await user.type(input, '15.000');

    expect(input).toHaveValue('15.00');
    expect(await screen.findByRole('alert')).toHaveTextContent(CATEGORY_VAT_MESSAGES.precision);
    await user.keyboard('{Backspace}');
    expect(input).toHaveValue('15.0');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.type(input, '0');
    expect(input).toHaveValue('15.00');
    await user.click(screen.getByRole('button', { name: 'Guardar IVA de Accesorios' }));

    expect(await screen.findByText('15 %')).toBeInTheDocument();
    expect(inventoryApi.updateCategoryVat).toHaveBeenCalledWith('category-1', '15.00');
  });

  it('shows a server error and retains the confirmed rate after a failed update', async () => {
    const serverMessage = 'No se pudo guardar la configuración del IVA';
    vi.mocked(inventoryApi.updateCategoryVat).mockRejectedValue(new Error(serverMessage));
    const { showToast } = renderCatalogPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Editar IVA de Accesorios' }));
    const input = screen.getByRole('textbox', { name: 'Nuevo IVA de Accesorios' });
    await userEvent.clear(input);
    await userEvent.type(input, '20');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar IVA de Accesorios' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(serverMessage);
    expect(showToast).toHaveBeenCalledWith(serverMessage, 'error');
    expect(screen.getByText(/IVA vigente:/)).toBeInTheDocument();
    expect(screen.getByText('12.5 %')).toBeInTheDocument();
    expect(input).toHaveValue('20');

    await userEvent.click(screen.getByRole('button', { name: 'Cancelar edición de IVA de Accesorios' }));
    expect(screen.getByText('12.5 %')).toBeInTheDocument();
  });

  it('updates one category without changing the confirmed IVA of another', async () => {
    renderCatalogPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Editar IVA de Accesorios' }));
    const input = screen.getByRole('textbox', { name: 'Nuevo IVA de Accesorios' });
    await userEvent.clear(input);
    await userEvent.type(input, '20');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar IVA de Accesorios' }));

    expect(await screen.findByText('20 %')).toBeInTheDocument();
    const foodRow = screen.getByText('Alimentos').closest('[role="listitem"]');
    expect(foodRow).not.toBeNull();
    expect(within(foodRow as HTMLElement).getByText('0 %')).toBeInTheDocument();
    expect(inventoryApi.updateCategoryVat).toHaveBeenCalledWith('category-1', '20');
  });

  it('keeps existing category name editing and its VAT display intact', async () => {
    vi.mocked(inventoryApi.updateCategory).mockResolvedValue({ ...categories[0], name: 'Accesorios premium' });
    renderCatalogPage((permission) => permission === 'inventory:read' || permission === 'inventory:manage-categories');

    await userEvent.click(await screen.findByRole('button', { name: 'Editar categoría Accesorios' }));
    await userEvent.clear(screen.getByRole('textbox', { name: 'Nombre de categoría' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Nombre de categoría' }), 'Accesorios premium');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(inventoryApi.updateCategory).toHaveBeenCalledWith('category-1', {
      name: 'Accesorios premium',
      description: 'Cuidado y paseo',
    });
    expect(await screen.findByText('Accesorios premium')).toBeInTheDocument();
    expect(screen.getByText('12.5 %')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Editar IVA de Accesorios premium' })).not.toBeInTheDocument();
  });

  it('does not render category VAT controls in the brands catalog', async () => {
    renderCatalogPage(() => true, 'brand');

    expect(await screen.findByText('Kong')).toBeInTheDocument();
    expect(screen.queryByText('IVA')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Editar IVA/ })).not.toBeInTheDocument();
  });

  it.each(['category', 'brand'] as const)('validates and creates a %s with a trimmed accented name', async (type) => {
    const user = userEvent.setup();
    const permission = type === 'category' ? 'inventory:manage-categories' : 'inventory:manage-brands';
    const created = type === 'category'
      ? { id: 'category-new', name: 'Muñeca ñandú' , vatRate: null }
      : { id: 'brand-new', name: 'Muñeca ñandú' };
    if (type === 'category') vi.mocked(inventoryApi.createCategory).mockResolvedValue(created as never);
    else vi.mocked(inventoryApi.createBrand).mockResolvedValue(created as never);
    const { showToast } = renderCatalogPage((candidate) => candidate === 'inventory:read' || candidate === permission, type);
    const name = await screen.findByPlaceholderText('Escribe un nombre');

    expect(name).toHaveAttribute('maxLength', '100');
    await user.type(name, '  Muñeca ñandú  ');
    await user.click(screen.getByRole('button', { name: 'Agregar' }));

    expect(type === 'category' ? inventoryApi.createCategory : inventoryApi.createBrand).toHaveBeenCalledWith('Muñeca ñandú');
    expect(await screen.findByText('Muñeca ñandú')).toBeInTheDocument();
    expect(name).toHaveValue('');
    expect(showToast).toHaveBeenCalledWith(`${type === 'category' ? 'Categoría' : 'Marca'} creada correctamente`, 'success');
  });

  it.each(['category', 'brand'] as const)('shows a field error and retains a rejected %s draft', async (type) => {
    const user = userEvent.setup();
    const permission = type === 'category' ? 'inventory:manage-categories' : 'inventory:manage-brands';
    const duplicateMessage = type === 'category' ? 'La categoría ya está registrada' : 'La marca ya está registrada';
    if (type === 'category') vi.mocked(inventoryApi.createCategory).mockRejectedValue(new Error(duplicateMessage));
    else vi.mocked(inventoryApi.createBrand).mockRejectedValue(new Error(duplicateMessage));
    const { showToast } = renderCatalogPage((candidate) => candidate === 'inventory:read' || candidate === permission, type);
    const name = await screen.findByPlaceholderText('Escribe un nombre');

    await user.click(screen.getByRole('button', { name: 'Agregar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(`Escribe un nombre de ${type === 'category' ? 'categoría' : 'marca'} válido.`);
    expect(inventoryApi.createCategory).not.toHaveBeenCalled();
    expect(inventoryApi.createBrand).not.toHaveBeenCalled();

    await user.type(name, '  Accesorios  ');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Agregar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(duplicateMessage);
    expect(name).toHaveValue('  Accesorios  ');
    expect(type === 'category' ? inventoryApi.createCategory : inventoryApi.createBrand).toHaveBeenCalledWith('Accesorios');
    expect(showToast).not.toHaveBeenCalledWith(duplicateMessage, 'error');

    await user.type(name, ' corregido');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each(['category', 'brand'] as const)('prevents duplicate %s requests while creation is pending', async (type) => {
    const user = userEvent.setup();
    const permission = type === 'category' ? 'inventory:manage-categories' : 'inventory:manage-brands';
    const created = type === 'category'
      ? { id: 'category-new', name: 'Nueva categoría', vatRate: null }
      : { id: 'brand-new', name: 'Nueva marca' };
    let finishCreate!: (value: typeof created) => void;
    const pendingCreate = new Promise<typeof created>((resolve) => { finishCreate = resolve; });
    if (type === 'category') vi.mocked(inventoryApi.createCategory).mockReturnValue(pendingCreate as never);
    else vi.mocked(inventoryApi.createBrand).mockReturnValue(pendingCreate as never);
    renderCatalogPage((candidate) => candidate === 'inventory:read' || candidate === permission, type);

    await user.type(await screen.findByPlaceholderText('Escribe un nombre'), created.name);
    await user.dblClick(screen.getByRole('button', { name: 'Agregar' }));
    expect(type === 'category' ? inventoryApi.createCategory : inventoryApi.createBrand).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Guardando…' })).toBeDisabled();

    await act(async () => finishCreate(created));
    expect(await within(screen.getByRole('list', { name: type === 'category' ? 'Categorías' : 'Marcas' }))
      .findByText(created.name)).toBeInTheDocument();
  });
});
