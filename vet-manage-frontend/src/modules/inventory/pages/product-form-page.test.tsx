import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastContext } from '../../../common/components/toast-context';
import { ApiError } from '../../../infrastructure/api/http-client';
import { inventoryApi } from '../services/inventory-api';
import type { CatalogItem, InventoryCategory, Product, ProductDetail } from '../types';
import { ProductFormPage } from './product-form-page';

vi.mock('../services/inventory-api', () => ({
  inventoryApi: {
    listCategories: vi.fn(),
    listBrands: vi.fn(),
    getProduct: vi.fn(),
    updateProduct: vi.fn(),
    createProduct: vi.fn(),
    createCategory: vi.fn(),
    createBrand: vi.fn(),
    updateProductMinimumStock: vi.fn(),
  },
}));

const showToast = vi.fn();

const product: ProductDetail = {
  id: 'product-1',
  code: 'PR-001',
  name: 'Alimento para perro',
  description: 'Saco de 15 kg',
  unitPrice: '25.50',
  stock: 10,
  minimumStock: null,
  category: { id: 'category-1', name: 'Alimentos' },
  brand: { id: 'brand-1', name: 'Dog Chow' },
  createdAt: '2026-11-19T00:00:00.000Z',
  updatedAt: '2026-11-19T00:00:00.000Z',
  batches: [],
};

function renderPage(path = '/inventory/products/product-1/edit') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ToastContext.Provider value={{ showToast, dismissToast: vi.fn(), confirm: vi.fn(async () => true) }}>
        <Routes>
          <Route path="/inventory/products" element={<Link to="/inventory/products/product-1/edit">Reabrir edición</Link>} />
          <Route path="/inventory/products/new" element={<ProductFormPage />} />
          <Route path="/inventory/products/:id/edit" element={<ProductFormPage />} />
        </Routes>
      </ToastContext.Provider>
    </MemoryRouter>,
  );
}

async function loadProduct(
  overrides: Partial<ProductDetail> = {},
  catalogs: { categories?: InventoryCategory[]; brands?: CatalogItem[] } = {},
) {
  vi.mocked(inventoryApi.listCategories).mockResolvedValue(catalogs.categories ?? []);
  vi.mocked(inventoryApi.listBrands).mockResolvedValue(catalogs.brands ?? []);
  vi.mocked(inventoryApi.getProduct).mockResolvedValue({ ...product, ...overrides });
  renderPage();
  await screen.findByLabelText('Código del producto');
}

async function selectBrand(user: ReturnType<typeof userEvent.setup>, name: string) {
  const input = screen.getByRole('combobox', { name: /Marca/ });
  await user.clear(input);
  await user.type(input, name);
  await user.click(await screen.findByRole('option', { name }));
}

describe('ProductFormPage control de concurrencia', () => {
  it('muestra un conflicto y permite recargar la versión más reciente del producto', async () => {
    const user = userEvent.setup();
    const conflictMessage = 'El producto cambió desde que lo abriste. Recarga la página antes de guardar.';
    vi.mocked(inventoryApi.updateProduct).mockRejectedValueOnce(new ApiError(conflictMessage, 409));
    await loadProduct();

    const name = screen.getByLabelText(/Nombre del producto/);
    await user.clear(name);
    await user.type(name, 'Edición local');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(conflictMessage);
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled();

    vi.mocked(inventoryApi.getProduct).mockResolvedValue({
      ...product,
      name: 'Edición de otra sesión',
      updatedAt: '2026-11-19T12:00:00.000Z',
    });
    await user.click(screen.getByRole('button', { name: 'Recargar datos' }));

    await waitFor(() => expect(inventoryApi.getProduct).toHaveBeenCalledTimes(2));
    expect(await screen.findByLabelText(/Nombre del producto/)).toHaveValue('Edición de otra sesión');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled();
  });
});

describe('ProductFormPage edición (HU-09)', () => {
  it('explica el límite de dos decimales antes de enviar un precio inválido', async () => {
    const user = userEvent.setup();
    await loadProduct();
    const price = screen.getByLabelText(/Precio unitario/);
    await user.clear(price);
    await user.type(price, '10.001');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    expect(await screen.findByText('El precio unitario debe tener como máximo dos decimales')).toBeInTheDocument();
    expect(inventoryApi.updateProduct).not.toHaveBeenCalled();
  });
});

describe('ProductFormPage stock mínimo (HU-03)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('guarda los datos generales y el stock mínimo con un solo botón y una sola petición', async () => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.updateProduct).mockResolvedValue({ ...product, name: 'Producto editado', minimumStock: 10 });
    await loadProduct();

    expect(screen.getByText('Valor actual: Sin configurar')).toBeInTheDocument();
    const name = screen.getByLabelText(/Nombre del producto/);
    await user.clear(name);
    await user.type(name, 'Producto editado');
    await user.type(screen.getByLabelText('Stock mínimo'), '10');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await waitFor(() => expect(inventoryApi.updateProduct).toHaveBeenCalledWith('product-1', expect.objectContaining({
      name: 'Producto editado',
      unitPrice: product.unitPrice,
      minimumStock: 10,
    }), product.updatedAt));
    expect(vi.mocked(inventoryApi.updateProduct).mock.calls[0][1]).not.toHaveProperty('code');
    expect(screen.getByLabelText('Código del producto')).toHaveTextContent('PR-001');
    expect(inventoryApi.updateProduct).toHaveBeenCalledOnce();
    expect(inventoryApi.updateProductMinimumStock).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith('Producto actualizado correctamente', 'success');
    expect(screen.getByText('Valor actual: 10')).toBeInTheDocument();
  });

  it.each(['category', 'brand'] as const)('opens a clearly empty %s creation mode and restores the previous choice on cancel', async (type) => {
    const user = userEvent.setup();
    const category = { id: 'category-1', name: 'Medicamentos', vatRate: null };
    const brand = { id: 'brand-1', name: 'Zoetis' };
    await loadProduct({ category, brand }, { categories: [category], brands: [brand] });

    const fieldLabel = type === 'category' ? /Categoría/ : /Marca/;
    const originalId = type === 'category' ? category.id : brand.id;
    const originalValue = type === 'category' ? originalId : brand.name;
    expect(screen.getByLabelText(fieldLabel)).toHaveValue(originalValue);
    await user.click(screen.getByRole('button', { name: new RegExp(`Crear nueva ${type === 'category' ? 'categoría' : 'marca'}`, 'i') }));

    const singular = type === 'category' ? 'categoría' : 'marca';
    const dialog = screen.getByRole('dialog', { name: `Crear nueva ${singular}` });
    const input = screen.getByLabelText(`Nueva ${singular}`);
    expect(input).toHaveValue('');
    expect(screen.queryByLabelText(fieldLabel)).not.toBeInTheDocument();
    expect(dialog).not.toHaveTextContent('La selección actual se conservará hasta confirmar la creación');
    expect(screen.queryByText(type === 'category' ? category.name : brand.name)).not.toBeInTheDocument();
    await user.type(input, `Borrador ${singular}`);
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

    expect(screen.getByLabelText(fieldLabel)).toHaveValue(originalValue);
    expect(inventoryApi.createCategory).not.toHaveBeenCalled();
    expect(inventoryApi.createBrand).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: new RegExp(`Crear nueva ${singular}`, 'i') }));
    expect(screen.getByLabelText(`Nueva ${singular}`)).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
  });

  it.each(['category', 'brand'] as const)('selects a newly created %s only after confirmation and ignores a double click', async (type) => {
    const user = userEvent.setup();
    const category = { id: 'category-1', name: 'Medicamentos', vatRate: null };
    const brand = { id: 'brand-1', name: 'Zoetis' };
    const newCategory = { id: 'category-2', name: 'Categoría Veterinaria', vatRate: null };
    const newBrand = { id: 'brand-2', name: 'Marca Veterinaria Nueva' };
    let finishCreate!: (item: typeof newBrand | typeof newCategory) => void;
    const createPromise = new Promise<typeof newBrand | typeof newCategory>((resolve) => { finishCreate = resolve; });
    if (type === 'category') vi.mocked(inventoryApi.createCategory).mockReturnValue(createPromise as never);
    else vi.mocked(inventoryApi.createBrand).mockReturnValue(createPromise as never);
    await loadProduct({ category, brand }, { categories: [category], brands: [brand] });

    await user.click(screen.getByRole('button', { name: new RegExp(`Crear nueva ${type === 'category' ? 'categoría' : 'marca'}`, 'i') }));
    const dialog = screen.getByRole('dialog');
    const input = within(dialog).getByRole('textbox');
    const newName = type === 'category' ? newCategory.name : newBrand.name;
    await user.type(input, newName);
    await user.dblClick(within(dialog).getByRole('button', { name: 'Crear' }));

    expect(screen.queryByLabelText(type === 'category' ? /Categoría/ : /Marca/)).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    expect(inventoryApi.createCategory).toHaveBeenCalledTimes(type === 'category' ? 1 : 0);
    expect(inventoryApi.createBrand).toHaveBeenCalledTimes(type === 'brand' ? 1 : 0);

    await act(async () => finishCreate(type === 'category' ? newCategory : newBrand));
    const referenceField = await screen.findByLabelText(type === 'category' ? /Categoría/ : /Marca/);
    await waitFor(() => expect(referenceField).toHaveValue(type === 'category' ? newCategory.id : newBrand.name));

    vi.mocked(inventoryApi.updateProduct).mockResolvedValue({
      ...product,
      category: type === 'category' ? newCategory : category,
      brand: type === 'brand' ? newBrand : brand,
    });
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(inventoryApi.updateProduct).toHaveBeenCalledWith('product-1', expect.objectContaining({
      [type]: { id: type === 'category' ? newCategory.id : newBrand.id },
    }), product.updatedAt));
  });

  it.each(['category', 'brand'] as const)('retains the %s draft and previous selection after a server rejection', async (type) => {
    const user = userEvent.setup();
    const category = { id: 'category-1', name: 'Medicamentos', vatRate: null };
    const brand = { id: 'brand-1', name: 'Zoetis' };
    const singular = type === 'category' ? 'categoría' : 'marca';
    const errorMessage = type === 'category' ? 'La categoría ya está registrada' : 'La marca ya está registrada';
    if (type === 'category') vi.mocked(inventoryApi.createCategory).mockRejectedValue(new Error(errorMessage));
    else vi.mocked(inventoryApi.createBrand).mockRejectedValue(new Error(errorMessage));
    await loadProduct({ category, brand }, { categories: [category], brands: [brand] });

    await user.click(screen.getByRole('button', { name: new RegExp(`Crear nueva ${singular}`, 'i') }));
    const input = screen.getByLabelText(`Nueva ${singular}`);
    await user.type(input, `Nombre repetido`);
    await user.click(screen.getByRole('button', { name: 'Crear' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(errorMessage);
    expect(input).toHaveValue('Nombre repetido');
    expect(screen.queryByLabelText(type === 'category' ? /Categoría/ : /Marca/)).not.toBeInTheDocument();
    expect(inventoryApi.updateProduct).not.toHaveBeenCalled();

    await user.type(input, ' corregido');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(input).toHaveValue('Nombre repetido corregido');
  });

  it.each(['category', 'brand'] as const)('validates empty, whitespace and length errors for %s and clears them after correction', async (type) => {
    const user = userEvent.setup();
    const category = { id: 'category-1', name: 'Medicamentos', vatRate: null };
    const brand = { id: 'brand-1', name: 'Zoetis' };
    const singular = type === 'category' ? 'categoría' : 'marca';
    await loadProduct({ category, brand }, { categories: [category], brands: [brand] });
    await user.click(screen.getByRole('button', { name: new RegExp(`Crear nueva ${singular}`, 'i') }));
    const input = screen.getByLabelText(`Nueva ${singular}`);
    expect(input).toHaveAttribute('maxLength', '100');

    for (const [invalidName, message] of [
      ['', `El nombre de la ${singular} es obligatorio.`],
      ['   ', `El nombre de la ${singular} es obligatorio.`],
      ['A', `El nombre de la ${singular} debe contener al menos 2 caracteres.`],
      ['x'.repeat(101), `El nombre de la ${singular} no puede superar los 100 caracteres.`],
    ]) {
      fireEvent.change(input, { target: { value: invalidName } });
      await user.click(screen.getByRole('button', { name: 'Crear' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(message);
      expect(inventoryApi.createCategory).not.toHaveBeenCalled();
      expect(inventoryApi.createBrand).not.toHaveBeenCalled();
      await user.clear(input);
    }

    fireEvent.change(input, { target: { value: 'Nombre válido' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
  });

  it.each([
    [new ApiError('No autenticado', 401), 'La sesión venció o ya no está disponible. Inicie sesión nuevamente.'],
    [new ApiError('No autorizado', 403), 'No tiene permiso para crear marca.'],
    [new TypeError('Failed to fetch'), 'Error de conexión. Verifique su conexión e inténtelo nuevamente.'],
    [new ApiError('Error interno', 500), 'El servidor no pudo crear la marca. Inténtelo nuevamente.'],
  ])('shows a recoverable %s error beside the inline field and retains the typed brand name', async (failure, message) => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.listCategories).mockResolvedValue([{ id: 'category-1', name: 'Alimentos', vatRate: null }]);
    vi.mocked(inventoryApi.listBrands).mockResolvedValue([{ id: 'brand-1', name: 'Dog Chow' }]);
    vi.mocked(inventoryApi.createBrand).mockRejectedValueOnce(failure);
    renderPage('/inventory/products/new');
    await screen.findByLabelText(/Nombre del producto/);
    await user.click(screen.getByRole('button', { name: /Crear nueva marca/ }));
    const input = screen.getByLabelText('Nueva marca');
    await user.type(input, 'Marca nueva');
    await user.click(screen.getByRole('button', { name: 'Crear' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(input).toHaveValue('Marca nueva');
    expect(screen.queryByRole('combobox', { name: /Marca/ })).not.toBeInTheDocument();

    vi.mocked(inventoryApi.createBrand).mockResolvedValueOnce({ id: 'brand-2', name: 'Marca nueva' });
    await user.click(screen.getByRole('button', { name: 'Crear' }));
    expect(await screen.findByRole('combobox', { name: /Marca/ })).toHaveValue('Marca nueva');
  });

  it('does not save a typed brand search unless an existing option is selected', async () => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.listCategories).mockResolvedValue([{ id: 'category-1', name: 'Alimentos', vatRate: null }]);
    vi.mocked(inventoryApi.listBrands).mockResolvedValue([{ id: 'brand-1', name: 'Marca existente' }]);
    renderPage('/inventory/products/new');
    await user.type(await screen.findByLabelText(/Nombre del producto/), 'Producto de prueba');
    await user.type(screen.getByLabelText(/Precio unitario/), '12.50');
    await user.selectOptions(screen.getByLabelText(/Categoría/), 'category-1');
    const brandInput = screen.getByRole('combobox', { name: /Marca/ });
    await user.clear(brandInput);
    await user.type(brandInput, 'Marca inventada');
    await user.click(screen.getByRole('button', { name: 'Registrar producto' }));

    expect(await screen.findByText('La marca es obligatoria')).toBeInTheDocument();
    expect(inventoryApi.createProduct).not.toHaveBeenCalled();
    expect(screen.getByRole('combobox', { name: /Marca/ })).toHaveValue('Marca inventada');
  });

  it('guarda solo el precio con el mismo PATCH y conserva el stock mínimo', async () => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.updateProduct).mockResolvedValue({ ...product, unitPrice: '30.00', minimumStock: 10 });
    await loadProduct({ minimumStock: 10 });

    const price = screen.getByLabelText(/Precio unitario/);
    await user.clear(price);
    await user.type(price, '30.00');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await waitFor(() => expect(inventoryApi.updateProduct).toHaveBeenCalledOnce());
    expect(inventoryApi.updateProduct).toHaveBeenCalledWith('product-1', expect.objectContaining({
      unitPrice: '30.00',
      minimumStock: 10,
    }), product.updatedAt);
    expect(vi.mocked(inventoryApi.updateProduct).mock.calls[0][1]).not.toHaveProperty('code');
    expect(inventoryApi.updateProductMinimumStock).not.toHaveBeenCalled();
  });

  it('escenario 2: actualiza el stock mínimo existente y muestra el nuevo valor', async () => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.updateProduct).mockResolvedValue({ ...product, minimumStock: 25 });
    await loadProduct({ minimumStock: 5 });

    const input = screen.getByLabelText('Stock mínimo');
    expect(screen.getByText('Valor actual: 5')).toBeInTheDocument();
    await user.clear(input);
    await user.type(input, '25');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await waitFor(() => expect(inventoryApi.updateProduct).toHaveBeenCalledWith('product-1', expect.objectContaining({ minimumStock: 25 }), product.updatedAt));
    expect(inventoryApi.updateProduct).toHaveBeenCalledOnce();
    expect(inventoryApi.updateProductMinimumStock).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith('Producto actualizado correctamente', 'success');
    expect(screen.getByText('Valor actual: 25')).toBeInTheDocument();
  });

  it('acepta 0 como umbral configurado', async () => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.updateProduct).mockResolvedValue({ ...product, minimumStock: 0 });
    await loadProduct({ minimumStock: 5 });

    const input = screen.getByLabelText('Stock mínimo');
    await user.clear(input);
    await user.type(input, '0');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await waitFor(() => expect(inventoryApi.updateProduct).toHaveBeenCalledWith('product-1', expect.objectContaining({ minimumStock: 0 }), product.updatedAt));
    expect(inventoryApi.updateProductMinimumStock).not.toHaveBeenCalled();
    expect(screen.getByText('Valor actual: 0')).toBeInTheDocument();
  });

  it.each([
    ['vacío', '', 'El stock mínimo debe ser un número entero mayor o igual a cero'],
    ['abc', 'abc', 'El stock mínimo solo permite números enteros'],
    ['$10', '$10', 'El stock mínimo no permite caracteres especiales'],
    ['2.5', '2.5', 'El stock mínimo debe ser un número entero'],
    ['-5', '-5', 'El stock mínimo no puede ser negativo'],
  ])('escenarios 3, 4 y 5: rechaza el valor %s sin llamar a la API', async (_scenario, value, message) => {
    const user = userEvent.setup();
    await loadProduct(value === '' ? { minimumStock: 10 } : {});

    const input = screen.getByLabelText('Stock mínimo');
    if (value) {
      await user.click(input);
      await user.paste(value);
    } else {
      await user.clear(input);
      expect(input).toHaveValue('');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    }
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(inventoryApi.updateProduct).not.toHaveBeenCalled();
    expect(inventoryApi.updateProductMinimumStock).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });

  it('descarta el mínimo sin guardar al cancelar y lo vuelve a cargar desde el servidor', async () => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.listCategories).mockResolvedValue([]);
    vi.mocked(inventoryApi.listBrands).mockResolvedValue([]);
    vi.mocked(inventoryApi.getProduct).mockResolvedValue({ ...product, minimumStock: 10 });
    renderPage();

    const minimumStock = await screen.findByLabelText('Stock mínimo');
    expect(minimumStock).toHaveValue('10');
    await user.clear(minimumStock);
    await user.type(minimumStock, '15');
    await user.click(screen.getByRole('link', { name: 'Cancelar' }));

    await user.click(await screen.findByRole('link', { name: 'Reabrir edición' }));
    await waitFor(() => expect(inventoryApi.getProduct).toHaveBeenCalledTimes(2));
    expect(await screen.findByLabelText('Stock mínimo')).toHaveValue('10');
    expect(inventoryApi.updateProduct).not.toHaveBeenCalled();
    expect(inventoryApi.updateProductMinimumStock).not.toHaveBeenCalled();
  });

  it('presenta un único botón para guardar producto y stock mínimo', async () => {
    await loadProduct({ minimumStock: 10 });

    expect(screen.getAllByRole('button', { name: 'Guardar cambios' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Guardar stock mínimo' })).not.toBeInTheDocument();
    expect(screen.getByText(/los datos generales y el stock mínimo se guardan juntos/i)).toBeInTheDocument();
  });

  it('no muestra éxito ni envía otra operación independiente si el guardado combinado falla', async () => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.updateProduct).mockRejectedValue(new Error('No se pudo guardar el stock mínimo'));
    await loadProduct();

    await user.type(screen.getByLabelText('Stock mínimo'), '10');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    expect(await screen.findByText('No se pudo guardar el stock mínimo')).toBeInTheDocument();
    expect(showToast).not.toHaveBeenCalledWith('No se pudo guardar el stock mínimo', 'error');
    expect(showToast).not.toHaveBeenCalledWith('Producto actualizado correctamente', 'success');
    expect(inventoryApi.updateProduct).toHaveBeenCalledOnce();
    expect(inventoryApi.updateProductMinimumStock).not.toHaveBeenCalled();
  });

  it('ignora el doble clic mientras el único guardado sigue pendiente', async () => {
    const user = userEvent.setup();
    let resolveUpdate!: (value: Product) => void;
    vi.mocked(inventoryApi.updateProduct).mockImplementationOnce(() => new Promise((resolve) => {
      resolveUpdate = resolve;
    }));
    await loadProduct({ minimumStock: 10 });

    await user.dblClick(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(inventoryApi.updateProduct).toHaveBeenCalledOnce());
    await act(async () => resolveUpdate({ ...product, minimumStock: 10 }));

    expect(inventoryApi.updateProduct).toHaveBeenCalledOnce();
    expect(inventoryApi.updateProductMinimumStock).not.toHaveBeenCalled();
  });

  it('ofrece stock mínimo opcional y código no editable al registrar un producto nuevo', async () => {
    vi.mocked(inventoryApi.listCategories).mockResolvedValue([]);
    vi.mocked(inventoryApi.listBrands).mockResolvedValue([]);
    renderPage('/inventory/products/new');

    await screen.findByLabelText('Stock mínimo');

    expect(screen.getByText('Se generará automáticamente al registrar el producto.')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Código del producto' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Stock mínimo')).toHaveValue('');
    expect(screen.queryByRole('button', { name: 'Guardar stock mínimo' })).not.toBeInTheDocument();
  });

  it('muestra el código existente como información no editable y no lo incluye en el PATCH', async () => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.updateProduct).mockResolvedValue(product);
    await loadProduct();

    const code = screen.getByLabelText('Código del producto');
    expect(code.tagName).toBe('OUTPUT');
    expect(code).toHaveTextContent('PR-001');
    expect(screen.queryByRole('textbox', { name: 'Código del producto' })).not.toBeInTheDocument();

    await user.clear(screen.getByLabelText(/Nombre del producto/));
    await user.type(screen.getByLabelText(/Nombre del producto/), 'Nombre actualizado');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await waitFor(() => expect(inventoryApi.updateProduct).toHaveBeenCalledOnce());
    expect(vi.mocked(inventoryApi.updateProduct).mock.calls[0][1]).not.toHaveProperty('code');
    expect(screen.getByLabelText('Código del producto')).toHaveTextContent('PR-001');
  });

  it('valida nombre no vacío tras trim, longitud máxima y permite caracteres legítimos', async () => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.updateProduct).mockResolvedValue(product);
    await loadProduct();
    const name = screen.getByLabelText(/Nombre del producto/);

    await user.clear(name);
    await user.type(name, '   ');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('El nombre del producto es obligatorio')).toBeInTheDocument();
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(inventoryApi.updateProduct).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();

    fireEvent.change(name, { target: { value: 'n'.repeat(151) } });
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('El nombre del producto no puede superar los 150 caracteres')).toBeInTheDocument();
    expect(name).toHaveAttribute('maxLength', '150');

    fireEvent.change(name, { target: { value: 'Muñeca ñandú – fórmula para cachorro' } });
    expect(screen.queryByText('El nombre del producto es obligatorio')).not.toBeInTheDocument();
    expect(screen.queryByText('El nombre del producto no puede superar los 150 caracteres')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(inventoryApi.updateProduct).toHaveBeenCalledWith(
      'product-1', expect.objectContaining({ name: 'Muñeca ñandú – fórmula para cachorro' }),
      product.updatedAt,
    ));
  });

  it('permite guardar sin descripción y limita el campo a 2000 caracteres', async () => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.updateProduct).mockResolvedValue({ ...product, description: null });
    await loadProduct();
    const description = screen.getByLabelText(/Descripción/);

    await user.clear(description);
    expect(description).toHaveAttribute('maxLength', '2000');
    expect(description).not.toHaveAttribute('aria-invalid', 'true');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await waitFor(() => expect(inventoryApi.updateProduct).toHaveBeenCalledWith('product-1', expect.objectContaining({ description: '' }), product.updatedAt));
    expect(screen.queryByText('La descripción es obligatoria')).not.toBeInTheDocument();
  });

  it.each([
    ['0', 0],
    ['10', 10],
    ['', undefined],
  ])('crea el producto enviando el mínimo opcional %s y muestra el código generado', async (minimumStockText, minimumStockValue) => {
    const user = userEvent.setup();
    const category = { id: 'category-1', name: 'Alimentos', vatRate: null };
    const brand = { id: 'brand-1', name: 'Dog Chow' };
    vi.mocked(inventoryApi.listCategories).mockResolvedValue([category]);
    vi.mocked(inventoryApi.listBrands).mockResolvedValue([brand]);
    vi.mocked(inventoryApi.createProduct).mockResolvedValue({ ...product, code: 'PR-042', minimumStock: minimumStockValue ?? null });
    renderPage('/inventory/products/new');

    await user.type(await screen.findByLabelText(/Nombre del producto/), 'Alimento para perro');
    await user.type(screen.getByPlaceholderText('Describe brevemente el producto (opcional)'), 'Saco de 15 kg');
    await user.type(screen.getByLabelText(/Precio unitario/), '25.50');
    await user.selectOptions(screen.getByLabelText(/Categoría/), 'category-1');
    await selectBrand(user, 'Dog Chow');
    if (minimumStockText) await user.type(screen.getByLabelText('Stock mínimo'), minimumStockText);
    await user.click(screen.getByRole('button', { name: 'Registrar producto' }));

    await waitFor(() => expect(inventoryApi.createProduct).toHaveBeenCalledOnce());
    const submitted = vi.mocked(inventoryApi.createProduct).mock.calls[0][0];
    expect(submitted).not.toHaveProperty('code');
    if (minimumStockValue === undefined) expect(submitted).not.toHaveProperty('minimumStock');
    else expect(submitted.minimumStock).toBe(minimumStockValue);
    expect(showToast).toHaveBeenCalledWith('Producto registrado correctamente. Código asignado: PR-042', 'success');
  });

  it.each([
    ['0', 'El precio unitario debe ser mayor que cero'],
    ['-5', 'El precio unitario no puede ser negativo'],
    ['10.999', 'El precio unitario debe tener como máximo dos decimales'],
    ['10000000000', 'El precio unitario excede el máximo de 9999999999.99'],
  ])('rechaza el precio %s antes de enviar el formulario', async (price, message) => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.listCategories).mockResolvedValue([{ id: 'category-1', name: 'Alimentos', vatRate: null }]);
    vi.mocked(inventoryApi.listBrands).mockResolvedValue([{ id: 'brand-1', name: 'Dog Chow' }]);
    renderPage('/inventory/products/new');

    await user.type(await screen.findByLabelText(/Nombre del producto/), 'Alimento para perro');
    await user.type(screen.getByPlaceholderText('Describe brevemente el producto (opcional)'), 'Saco de 15 kg');
    const unitPrice = screen.getByLabelText(/Precio unitario/);
    await user.click(unitPrice);
    await user.paste(price);
    await user.selectOptions(screen.getByLabelText(/Categoría/), 'category-1');
    await selectBrand(user, 'Dog Chow');
    await user.click(screen.getByRole('button', { name: 'Registrar producto' }));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(inventoryApi.createProduct).not.toHaveBeenCalled();
  });

  it.each([
    ['-', 'El precio unitario no puede ser negativo'],
    ['0', 'El precio unitario debe tener como máximo dos decimales'],
    ['a', 'El precio unitario solo permite números'],
    ['@', 'El precio unitario no permite caracteres especiales'],
    ['.', 'El precio unitario solo permite un separador decimal'],
    [',', 'Utiliza un punto para separar los decimales'],
  ])('keeps a valid price visible when the attempted input %s is rejected', async (character, message) => {
    const user = userEvent.setup();
    await loadProduct();
    const price = screen.getByLabelText(/Precio unitario/);
    await user.clear(price);
    await user.type(price, '19.28');

    await user.type(price, character);

    expect(price).toHaveValue('19.28');
    expect(await screen.findByText(message)).toBeInTheDocument();
    await user.clear(price);
    await user.type(price, '19.22');
    expect(screen.queryByText(message)).not.toBeInTheDocument();
  });

  it.each(['1', '1.2', '1.25', '10', '10.50', '999.99'])('acepta un precio válido con el formato %s', async (unitPrice) => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.updateProduct).mockResolvedValue(product);
    await loadProduct();

    const price = screen.getByLabelText(/Precio unitario/);
    await user.clear(price);
    await user.type(price, unitPrice);
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await waitFor(() => expect(inventoryApi.updateProduct).toHaveBeenCalledWith(
      'product-1', expect.objectContaining({ unitPrice }),
      product.updatedAt,
    ));
    expect(inventoryApi.updateProduct).toHaveBeenCalledOnce();
  });

  it('permite pegar texto inválido, corregir el precio y guardar sin error obsoleto', async () => {
    const user = userEvent.setup();
    await loadProduct();
    const price = screen.getByLabelText(/Precio unitario/);

    await user.clear(price);
    await user.click(price);
    await user.paste('1,250');

    expect(price).toHaveValue('');
    expect(await screen.findByText('Utiliza un punto para separar los decimales')).toBeInTheDocument();
    await user.clear(price);
    await user.type(price, '19.22');
    expect(screen.queryByText('Utiliza un punto para separar los decimales')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(inventoryApi.updateProduct).toHaveBeenCalledWith('product-1', expect.objectContaining({ unitPrice: '19.22' }), product.updatedAt));
  });

  it('permite sustituir una selección en medio del precio sin saltar la edición del valor', async () => {
    const user = userEvent.setup();
    await loadProduct();
    const price = screen.getByLabelText(/Precio unitario/) as HTMLInputElement;
    await user.clear(price);
    await user.type(price, '10.50');
    price.focus();
    price.setSelectionRange(3, 4);

    await user.paste('9');

    expect(price).toHaveValue('10.90');
  });

  it('permite borrar el último decimal sobrante y guardar 19.22', async () => {
    const user = userEvent.setup();
    await loadProduct();
    const price = screen.getByLabelText(/Precio unitario/);
    await user.clear(price);
    await user.type(price, '19.222');

    expect(price).toHaveValue('19.22');
    expect(screen.getByText('El precio unitario debe tener como máximo dos decimales')).toBeInTheDocument();

    await user.keyboard('{Backspace}');
    expect(price).toHaveValue('19.2');
    await user.keyboard('2');

    expect(price).toHaveValue('19.22');
    expect(screen.queryByText('El precio unitario debe tener como máximo dos decimales')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(inventoryApi.updateProduct).toHaveBeenCalledWith('product-1', expect.objectContaining({ unitPrice: '19.22' }), product.updatedAt));
  });

  it('Delete y el reemplazo de una selección siguen funcionando tras un decimal rechazado', async () => {
    const user = userEvent.setup();
    await loadProduct();
    const price = screen.getByLabelText(/Precio unitario/) as HTMLInputElement;
    await user.clear(price);
    await user.type(price, '19.222');
    expect(price).toHaveValue('19.22');
    expect(screen.getByText('El precio unitario debe tener como máximo dos decimales')).toBeInTheDocument();

    price.setSelectionRange(4, 5);
    await user.keyboard('{Delete}');
    expect(price).toHaveValue('19.2');
    expect(screen.queryByText('El precio unitario debe tener como máximo dos decimales')).not.toBeInTheDocument();
    price.setSelectionRange(4, 4);
    await user.paste('2');

    expect(price).toHaveValue('19.22');
  });

  it('permite corregir el precio desde otra posición después de rechazar un carácter', async () => {
    const user = userEvent.setup();
    await loadProduct();
    const price = screen.getByLabelText(/Precio unitario/) as HTMLInputElement;
    await user.clear(price);
    await user.type(price, '19.222');
    expect(screen.getByText('El precio unitario debe tener como máximo dos decimales')).toBeInTheDocument();

    price.setSelectionRange(0, 0);
    await user.keyboard('8');

    expect(price).toHaveValue('819.22');
    expect(screen.queryByText('El precio unitario debe tener como máximo dos decimales')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(inventoryApi.updateProduct).toHaveBeenCalledWith('product-1', expect.objectContaining({ unitPrice: '819.22' }), product.updatedAt));
  });

  it('permite corregir stock mínimo pegado como negativo y guardar 0', async () => {
    const user = userEvent.setup();
    await loadProduct({ minimumStock: 10 });
    const minimumStock = screen.getByLabelText('Stock mínimo') as HTMLInputElement;
    minimumStock.focus();
    minimumStock.setSelectionRange(0, minimumStock.value.length);
    await user.paste('-1');

    expect(minimumStock).toHaveValue('10');
    expect(await screen.findByText('El stock mínimo no puede ser negativo')).toBeInTheDocument();
    minimumStock.setSelectionRange(0, minimumStock.value.length);
    await user.keyboard('{Control>}a{/Control}0');
    expect(minimumStock).toHaveValue('0');
    expect(screen.queryByText('El stock mínimo no puede ser negativo')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(inventoryApi.updateProduct).toHaveBeenCalledWith('product-1', expect.objectContaining({ minimumStock: 0 }), product.updatedAt));
    expect(inventoryApi.updateProductMinimumStock).not.toHaveBeenCalled();
  });

  it('permite borrar stock decimal inválido, escribir 10 y guardar', async () => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.updateProduct).mockResolvedValue({ ...product, minimumStock: 10 });
    await loadProduct({ minimumStock: 5 });
    const minimumStock = screen.getByLabelText('Stock mínimo');

    await user.clear(minimumStock);
    await user.type(minimumStock, '2.5');
    expect(minimumStock).toHaveValue('25');
    expect(screen.getByText('El stock mínimo debe ser un número entero')).toBeInTheDocument();

    await user.clear(minimumStock);
    await user.type(minimumStock, '10');
    expect(minimumStock).toHaveValue('10');
    expect(screen.queryByText('El stock mínimo debe ser un número entero')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await waitFor(() => expect(inventoryApi.updateProduct).toHaveBeenCalledWith('product-1', expect.objectContaining({ minimumStock: 10 }), product.updatedAt));
  });

  it.each([
    ['-', 'El stock mínimo no puede ser negativo'],
    ['.', 'El stock mínimo debe ser un número entero'],
    [',', 'El stock mínimo debe ser un número entero'],
    ['a', 'El stock mínimo solo permite números enteros'],
    ['@', 'El stock mínimo no permite caracteres especiales'],
    ['e', 'El stock mínimo no permite caracteres especiales'],
    ['+', 'El stock mínimo no permite caracteres especiales'],
  ])('rejects stock character %s immediately, preserves the value and allows correction', async (character, message) => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.updateProduct).mockResolvedValue({ ...product, minimumStock: 0 });
    await loadProduct({ minimumStock: 10 });
    const minimumStock = screen.getByLabelText('Stock mínimo');

    await user.type(minimumStock, character);

    expect(minimumStock).toHaveValue('10');
    expect(await screen.findByText(message)).toBeInTheDocument();
    await user.clear(minimumStock);
    expect(screen.queryByText(message)).not.toBeInTheDocument();
    await user.type(minimumStock, '0');
    expect(minimumStock).toHaveValue('0');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(inventoryApi.updateProduct).toHaveBeenCalledWith('product-1', expect.objectContaining({ minimumStock: 0 }), product.updatedAt));
  });

  it.each([
    ['-5', 'El precio unitario no puede ser negativo'],
    ['19.999', 'El precio unitario debe tener como máximo dos decimales'],
    ['19.2.5', 'El precio unitario solo permite un separador decimal'],
    ['19,28', 'Utiliza un punto para separar los decimales'],
    ['12abc', 'El precio unitario solo permite números'],
    ['1e5', 'El precio unitario no permite caracteres especiales'],
    ['10+2', 'El precio unitario no permite caracteres especiales'],
    ['10/2', 'El precio unitario no permite caracteres especiales'],
    ['10@2', 'El precio unitario no permite caracteres especiales'],
  ])('rechaza el pegado inválido de precio %s y permite corregirlo', async (invalidPrice, errorMessage) => {
    const user = userEvent.setup();
    await loadProduct();
    const price = screen.getByLabelText(/Precio unitario/) as HTMLInputElement;
    price.focus();
    price.setSelectionRange(0, price.value.length);

    await user.paste(invalidPrice);

    expect(price).toHaveValue(product.unitPrice);
    expect(await screen.findByText(errorMessage)).toBeInTheDocument();
    price.setSelectionRange(0, price.value.length);
    await user.paste('19.22');
    expect(price).toHaveValue('19.22');
    expect(screen.queryByText(errorMessage)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(inventoryApi.updateProduct).toHaveBeenCalledWith('product-1', expect.objectContaining({ unitPrice: '19.22' }), product.updatedAt));
  });

  it.each([
    ['2.5', 'El stock mínimo debe ser un número entero'],
    ['abc', 'El stock mínimo solo permite números enteros'],
    ['1e3', 'El stock mínimo no permite caracteres especiales'],
    ['10@2', 'El stock mínimo no permite caracteres especiales'],
  ])('permite corregir un pegado inválido de stock mínimo: %s', async (invalidMinimum, errorMessage) => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.listCategories).mockResolvedValue([{ id: 'category-1', name: 'Alimentos', vatRate: null }]);
    vi.mocked(inventoryApi.listBrands).mockResolvedValue([{ id: 'brand-1', name: 'Dog Chow' }]);
    renderPage('/inventory/products/new');
    const minimum = await screen.findByLabelText('Stock mínimo');
    await user.type(screen.getByLabelText(/Nombre del producto/), 'Alimento para perro');
    await user.type(screen.getByPlaceholderText('Describe brevemente el producto (opcional)'), 'Saco de 15 kg');
    await user.type(screen.getByLabelText(/Precio unitario/), '25.50');
    await user.selectOptions(screen.getByLabelText(/Categoría/), 'category-1');
    await selectBrand(user, 'Dog Chow');
    await user.click(minimum);
    await user.paste(invalidMinimum);

    expect(minimum).toHaveValue('');
    expect(screen.getByText(errorMessage)).toBeInTheDocument();
    (minimum as HTMLInputElement).setSelectionRange(0, invalidMinimum.length);
    await user.paste('0');
    expect(minimum).toHaveValue('0');
    expect(screen.queryByText(errorMessage)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Registrar producto' }));
    await waitFor(() => expect(inventoryApi.createProduct).toHaveBeenCalledWith(expect.objectContaining({ minimumStock: 0 })));
  });

  it.each([
    ['-1', 'El stock mínimo no puede ser negativo'],
    ['2.5', 'El stock mínimo debe ser un número entero'],
    ['abc', 'El stock mínimo solo permite números enteros'],
  ])('rechaza minimumStock %s al crear el producto', async (minimumStockValue, message) => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.listCategories).mockResolvedValue([{ id: 'category-1', name: 'Alimentos', vatRate: null }]);
    vi.mocked(inventoryApi.listBrands).mockResolvedValue([{ id: 'brand-1', name: 'Dog Chow' }]);
    renderPage('/inventory/products/new');

    await user.type(await screen.findByLabelText(/Nombre del producto/), 'Alimento para perro');
    await user.type(screen.getByPlaceholderText('Describe brevemente el producto (opcional)'), 'Saco de 15 kg');
    await user.type(screen.getByLabelText(/Precio unitario/), '25.50');
    await user.selectOptions(screen.getByLabelText(/Categoría/), 'category-1');
    await selectBrand(user, 'Dog Chow');
    await user.click(screen.getByLabelText('Stock mínimo'));
    await user.paste(minimumStockValue);
    await user.click(screen.getByRole('button', { name: 'Registrar producto' }));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(inventoryApi.createProduct).not.toHaveBeenCalled();
  });
});
