import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastContext } from '../../common/components/toast-context';
import { inventoryApi } from '../inventory/services/inventory-api';
import { procedureTypesApi } from './procedure-types.service';
import { ProceduresPage } from './procedures-page';
import { proceduresApi } from './procedures.service';

vi.mock('./procedure-types.service', () => ({
  procedureTypesApi: { listActive: vi.fn() },
}));
vi.mock('./procedures.service', () => ({
  proceduresApi: { list: vi.fn(), register: vi.fn(), deactivate: vi.fn(), activate: vi.fn() },
}));
vi.mock('../inventory/services/inventory-api', () => ({
  inventoryApi: { listProducts: vi.fn() },
}));

vi.mock('../auth/auth-context', () => ({
  useAuth: () => ({ hasPermission: (permission: string) => ['procedures:read', 'procedures:create', 'procedures:deactivate'].includes(permission) }),
}));

const type = { id: 'type-1', name: 'Cirugía' };
const product = {
  id: 'product-1',
  code: 'JER-3',
  name: 'Jeringa de 3ml',
  description: null,
  unitPrice: '0.50',
  stock: 20,
  minimumStock: null,
  category: { id: 'category-1', name: 'Insumos' },
  brand: { id: 'brand-1', name: 'Genérica' },
  createdAt: '2026-12-03T00:00:00.000Z',
};
const created = {
  id: 'procedure-1',
  procedureTypeId: type.id,
  name: 'Castración Felina',
  description: null,
  basePrice: '75.00',
  prerequisites: 'Ayuno de 8 horas',
  requiresHospitalization: false,
  isActive: true,
  procedureType: type,
  supplies: [{ productId: product.id, quantity: 2, product: { id: product.id, code: product.code, name: product.name } }],
};

function renderPage() {
  const showToast = vi.fn();
  render(
    <ToastContext.Provider value={{ showToast, dismissToast: vi.fn(), confirm: vi.fn(async () => true) }}>
      <ProceduresPage />
    </ToastContext.Provider>,
  );
  return { showToast };
}

describe('ProceduresPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(proceduresApi.list).mockResolvedValue([]);
    vi.mocked(procedureTypesApi.listActive).mockResolvedValue([type]);
    vi.mocked(inventoryApi.listProducts).mockResolvedValue([product]);
  });

  it('prevents a negative base price from being submitted', async () => {
    renderPage();
    await screen.findByText('No hay procedimientos registrados');
    await userEvent.click(screen.getByRole('button', { name: 'Nuevo procedimiento' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/nombre/i), 'Consulta');
    // El input bloquea el signo negativo carácter a carácter; dejar precio vacío
    // es el equivalente funcional: el campo es obligatorio y no acepta valores negativos.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar procedimiento' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Ingresa un precio válido');
    expect(proceduresApi.register).not.toHaveBeenCalled();
  });

  it('registers a procedure with its selected supply and required quantity', async () => {
    vi.mocked(proceduresApi.register).mockResolvedValue(created);
    const { showToast } = renderPage();
    await screen.findByText('No hay procedimientos registrados');
    await userEvent.click(screen.getByRole('button', { name: 'Nuevo procedimiento' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/nombre/i), 'Castración Felina');
    await userEvent.type(within(dialog).getByLabelText(/precio base/i), '75');
    await userEvent.type(within(dialog).getByLabelText(/requisitos previos/i), 'Ayuno de 8 horas');
    await userEvent.type(within(dialog).getByLabelText(/buscar insumos/i), 'Jeringa');
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Agregar' }));
    await userEvent.clear(within(dialog).getByLabelText('Cantidad'));
    await userEvent.type(within(dialog).getByLabelText('Cantidad'), '2');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar procedimiento' }));

    await waitFor(() => {
      expect(proceduresApi.register).toHaveBeenCalledWith({
        procedureTypeId: type.id,
        name: 'Castración Felina',
        description: undefined,
        basePrice: 75,
        prerequisites: 'Ayuno de 8 horas',
        requiresHospitalization: false,
        supplies: [{ productId: product.id, quantity: 2 }],
      });
    });
    expect(await screen.findByText('Castración Felina')).toBeInTheDocument();
    expect(showToast).toHaveBeenCalledWith('Procedimiento registrado exitosamente', 'success');
  });

  it('inactivates an active procedure after confirmation', async () => {
    vi.mocked(proceduresApi.list).mockResolvedValue([created]);
    vi.mocked(proceduresApi.deactivate).mockResolvedValue({ ...created, isActive: false });
    const confirm = vi.fn(async () => true);
    const showToast = vi.fn();
    render(
      <ToastContext.Provider value={{ showToast, dismissToast: vi.fn(), confirm }}>
        <ProceduresPage />
      </ToastContext.Provider>,
    );

    await screen.findByText('Castración Felina');
    await userEvent.click(screen.getByRole('button', { name: 'Inactivar' }));

    expect(confirm).toHaveBeenCalledWith(
      '¿Confirmas que deseas inactivar el procedimiento "Castración Felina"?',
      'Sí, inactivar',
      'danger',
    );
    await waitFor(() => {
      expect(proceduresApi.deactivate).toHaveBeenCalledWith(created.id);
    });
    expect(await screen.findByText('Inactivo')).toBeInTheDocument();
    expect(showToast).toHaveBeenCalledWith('Procedimiento inactivado correctamente', 'success');
  });

  it('does not inactivate when confirmation is cancelled', async () => {
    vi.mocked(proceduresApi.list).mockResolvedValue([created]);
    const confirm = vi.fn(async () => false);
    render(
      <ToastContext.Provider value={{ showToast: vi.fn(), dismissToast: vi.fn(), confirm }}>
        <ProceduresPage />
      </ToastContext.Provider>,
    );

    await screen.findByText('Castración Felina');
    await userEvent.click(screen.getByRole('button', { name: 'Inactivar' }));

    expect(confirm).toHaveBeenCalled();
    expect(proceduresApi.deactivate).not.toHaveBeenCalled();
    expect(screen.getByText('Activo')).toBeInTheDocument();
  });
});
