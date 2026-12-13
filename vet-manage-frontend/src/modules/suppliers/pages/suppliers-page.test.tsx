import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastContext } from '../../../common/components/toast-context';
import { ApiError } from '../../../infrastructure/api/http-client';
import { AuthContext } from '../../auth/auth-context';
import type { AuthContextValue } from '../../auth/auth-context';
import { RequirePermission } from '../../auth/components/require-permission';
import { suppliersApi } from '../services/suppliers-api';
import type { SupplierListResponse } from '../types';
import { SuppliersPage } from './suppliers-page';

vi.mock('../services/suppliers-api', () => ({
  suppliersApi: {
    list: vi.fn(),
    get: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    deactivate: vi.fn(),
    activate: vi.fn(),
  },
}));

const activeSupplier = {
  id: 'supplier-1',
  businessName: 'Distribuidora Activa',
  ruc: '0012345678001',
  isActive: true,
  createdAt: '2026-11-20T10:00:00.000Z',
  updatedAt: '2026-11-20T10:00:00.000Z',
};
const inactiveSupplier = {
  ...activeSupplier,
  id: 'supplier-2',
  businessName: 'Distribuidora Inactiva',
  ruc: '0009876543001',
  isActive: false,
};
const firstPage: SupplierListResponse = {
  items: [activeSupplier, inactiveSupplier],
  page: 1,
  pageSize: 10,
  total: 11,
  totalPages: 2,
};
const secondPage: SupplierListResponse = {
  items: [{ ...activeSupplier, id: 'supplier-11', businessName: 'Último proveedor' }],
  page: 2,
  pageSize: 10,
  total: 11,
  totalPages: 2,
};

const session = {
  mustChangePassword: false,
  user: { id: 'manager-1', firstName: 'Gerente', lastName: 'Vet', email: 'manager@example.test', roles: [], permissions: [] },
};

function renderSuppliersPage(
  hasPermission: AuthContextValue['hasPermission'] = () => true,
  guardRead = false,
) {
  const showToast = vi.fn();
  const confirm = vi.fn(async () => true);
  const auth: AuthContextValue = {
    status: 'authenticated',
    session,
    login: vi.fn(async () => session),
    logout: vi.fn(async () => undefined),
    hasPermission,
  };
  const page = guardRead
    ? <RequirePermission permission="suppliers:read"><SuppliersPage /></RequirePermission>
    : <SuppliersPage />;

  const view = render(
    <AuthContext.Provider value={auth}>
      <ToastContext.Provider value={{ showToast, dismissToast: vi.fn(), confirm }}>
        <MemoryRouter initialEntries={['/inventory/suppliers']}>{page}</MemoryRouter>
      </ToastContext.Provider>
    </AuthContext.Provider>,
  );
  return { ...view, showToast, confirm };
}

describe('SuppliersPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(suppliersApi.list).mockResolvedValue(firstPage);
    vi.mocked(suppliersApi.deactivate).mockResolvedValue({ ...activeSupplier, isActive: false });
    vi.mocked(suppliersApi.activate).mockResolvedValue({ ...inactiveSupplier, isActive: true });
  });

  it('muestra razón social, RUC y estados Activo/Inactivo', async () => {
    renderSuppliersPage();

    expect(await screen.findByText('Distribuidora Activa')).toBeInTheDocument();
    expect(screen.getByText('0012345678001')).toBeInTheDocument();
    expect(screen.getByText('Activo')).toBeInTheDocument();
    expect(screen.getByText('Distribuidora Inactiva')).toBeInTheDocument();
    expect(screen.getByText('0009876543001')).toBeInTheDocument();
    expect(screen.getByText('Inactivo')).toBeInTheDocument();
  });

  it('consulta la página siguiente usando el resultado de paginación del servidor', async () => {
    vi.mocked(suppliersApi.list)
      .mockResolvedValueOnce(firstPage)
      .mockResolvedValueOnce(secondPage);
    renderSuppliersPage();

    expect(await screen.findByText('Página 1 de 2')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Siguiente' }));

    expect(await screen.findByText('Último proveedor')).toBeInTheDocument();
    expect(suppliersApi.list).toHaveBeenNthCalledWith(2, { page: 2, pageSize: 10 });
    expect(screen.getByText('Página 2 de 2')).toBeInTheDocument();
  });

  it('envía búsqueda y filtro de inactivos al backend', async () => {
    vi.mocked(suppliersApi.list).mockResolvedValueOnce(firstPage).mockResolvedValueOnce({
      items: [inactiveSupplier], page: 1, pageSize: 10, total: 1, totalPages: 1,
    });
    renderSuppliersPage();

    await screen.findByText('Distribuidora Activa');
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar por razón social o RUC' }), 'Distribuidora');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Estado' }), 'INACTIVE');
    await userEvent.click(screen.getByRole('button', { name: 'Buscar' }));

    await waitFor(() => expect(suppliersApi.list).toHaveBeenNthCalledWith(2, {
      page: 1,
      pageSize: 10,
      search: 'Distribuidora',
      status: 'INACTIVE',
    }));
    expect(await screen.findByText('Distribuidora Inactiva')).toBeInTheDocument();
  });

  it('muestra estados de carga, lista vacía y permite reintentar errores', async () => {
    let finishRequest!: (result: SupplierListResponse) => void;
    vi.mocked(suppliersApi.list).mockReturnValueOnce(new Promise((resolve) => { finishRequest = resolve; }));
    renderSuppliersPage();
    expect(screen.getByRole('status')).toHaveTextContent('Cargando proveedores');

    finishRequest({ items: [], page: 1, pageSize: 10, total: 0, totalPages: 0 });
    expect(await screen.findByText('Aún no hay proveedores registrados')).toBeInTheDocument();

    vi.mocked(suppliersApi.list).mockRejectedValueOnce(new Error('No hay conexión'));
    await userEvent.click(screen.getByRole('button', { name: 'Buscar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión');

    vi.mocked(suppliersApi.list).mockResolvedValueOnce(firstPage);
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Distribuidora Activa')).toBeInTheDocument();
  });

  it('muestra cada acción solo al permiso correspondiente y al estado que permite', async () => {
    const authorized = renderSuppliersPage((permission) =>
      permission === 'suppliers:deactivate' || permission === 'suppliers:activate',
    );

    expect(await screen.findByRole('button', { name: 'Desactivar proveedor Distribuidora Activa' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Desactivar proveedor Distribuidora Inactiva' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Activar proveedor Distribuidora Inactiva' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Activar proveedor Distribuidora Activa' })).not.toBeInTheDocument();
    authorized.unmount();

    renderSuppliersPage((permission) => permission === 'suppliers:read');

    await screen.findByText('Distribuidora Activa');
    expect(screen.queryByRole('link', { name: /Registrar proveedor/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Editar proveedor Distribuidora Activa' })).not.toBeInTheDocument();
    expect(screen.queryByText('Desactivación pendiente')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /desactivar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /activar/i })).not.toBeInTheDocument();
  });

  it('permite cancelar la confirmación sin enviar PATCH ni mostrar éxito', async () => {
    const { confirm, showToast } = renderSuppliersPage();
    confirm.mockResolvedValueOnce(false);

    await screen.findByText('Distribuidora Activa');
    await userEvent.click(screen.getByRole('button', { name: 'Desactivar proveedor Distribuidora Activa' }));

    expect(confirm).toHaveBeenCalledWith(
      expect.stringContaining('Distribuidora Activa'),
      'Sí, desactivar',
      'danger',
      'Cancelar',
    );
    expect(suppliersApi.deactivate).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalledWith('Proveedor desactivado correctamente.', 'success');
  });

  it('permite cancelar la activación sin enviar PATCH y conserva el estado inactivo', async () => {
    const { confirm, showToast } = renderSuppliersPage();
    confirm.mockResolvedValueOnce(false);

    await screen.findByText('Distribuidora Inactiva');
    await userEvent.click(screen.getByRole('button', { name: 'Activar proveedor Distribuidora Inactiva' }));

    expect(confirm).toHaveBeenCalledWith(
      '¿Confirma que desea activar a Distribuidora Inactiva? Volverá a estar disponible para nuevas órdenes de compra. Sus datos e historial se conservarán',
      'Sí, activar',
      'success',
      'Cancelar',
    );
    expect(suppliersApi.activate).not.toHaveBeenCalled();
    expect(screen.getByText('Inactivo')).toBeInTheDocument();
    expect(showToast).not.toHaveBeenCalledWith('Proveedor activado correctamente', 'success');
  });

  it('activa solo después de una respuesta exitosa y actualiza la fila', async () => {
    const updated = { ...inactiveSupplier, isActive: true };
    vi.mocked(suppliersApi.list)
      .mockResolvedValueOnce(firstPage)
      .mockResolvedValueOnce({ ...firstPage, items: [activeSupplier, updated] });
    vi.mocked(suppliersApi.activate).mockResolvedValueOnce(updated);
    const { showToast } = renderSuppliersPage();

    await screen.findByText('Distribuidora Inactiva');
    await userEvent.click(screen.getByRole('button', { name: 'Activar proveedor Distribuidora Inactiva' }));

    await waitFor(() => expect(suppliersApi.activate).toHaveBeenCalledOnce());
    expect(suppliersApi.activate).toHaveBeenCalledWith(inactiveSupplier.id);
    expect(await screen.findAllByText('Activo')).toHaveLength(2);
    expect(showToast).toHaveBeenCalledWith('Proveedor activado correctamente', 'success');
    expect(suppliersApi.list).toHaveBeenCalledTimes(2);
  });

  it.each([
    [new ApiError('Unauthenticated', 401), 'La sesión venció o ya no está disponible. Inicie sesión nuevamente.'],
    [new ApiError('Forbidden', 403), 'No tiene permiso para activar proveedores.'],
    [new ApiError('Missing', 404), 'El proveedor ya no existe. Actualice el listado.'],
    [new ApiError('Active', 409, { code: 'SUPPLIER_ALREADY_ACTIVE' }), 'El proveedor ya está activo.'],
    [new TypeError('Failed to fetch'), 'Error de conexión. Verifique su conexión e inténtelo nuevamente.'],
    [new ApiError('Internal server error', 500), 'El servidor no pudo activar el proveedor. Inténtelo nuevamente más tarde.'],
  ])('muestra el error específico al activar y permite reintentar', async (failure, message) => {
    vi.mocked(suppliersApi.activate).mockRejectedValueOnce(failure);
    const { showToast } = renderSuppliersPage();

    await screen.findByText('Distribuidora Inactiva');
    await userEvent.click(screen.getByRole('button', { name: 'Activar proveedor Distribuidora Inactiva' }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(message, 'error'));

    expect(screen.getByText('Inactivo')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Activar proveedor Distribuidora Inactiva' })).toBeEnabled();
    vi.mocked(suppliersApi.activate).mockResolvedValueOnce({ ...inactiveSupplier, isActive: true });
    await userEvent.click(screen.getByRole('button', { name: 'Activar proveedor Distribuidora Inactiva' }));
    await waitFor(() => expect(suppliersApi.activate).toHaveBeenCalledTimes(2));
  });

  it('evita activaciones duplicadas y muestra éxito solo después de la respuesta', async () => {
    let finishRequest!: (result: SupplierListResponse['items'][number]) => void;
    vi.mocked(suppliersApi.activate).mockReturnValueOnce(new Promise((resolve) => { finishRequest = resolve; }));
    const { confirm, showToast } = renderSuppliersPage();
    let approve!: (accepted: boolean) => void;
    confirm.mockReturnValueOnce(new Promise((resolve) => { approve = resolve; }));

    await screen.findByText('Distribuidora Inactiva');
    await userEvent.click(screen.getByRole('button', { name: 'Activar proveedor Distribuidora Inactiva' }));
    const processingButton = screen.getByRole('button', { name: 'Activar proveedor Distribuidora Inactiva' });
    expect(processingButton).toBeDisabled();
    expect(processingButton).toHaveTextContent('Activando…');
    expect(suppliersApi.activate).not.toHaveBeenCalled();
    approve(true);

    await waitFor(() => expect(suppliersApi.activate).toHaveBeenCalledOnce());
    expect(showToast).not.toHaveBeenCalledWith('Proveedor activado correctamente', 'success');
    finishRequest({ ...inactiveSupplier, isActive: true });
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Proveedor activado correctamente', 'success'));
  });

  it('retira el proveedor activado del filtro de inactivos y conserva búsqueda y página', async () => {
    vi.mocked(suppliersApi.list)
      .mockResolvedValueOnce(firstPage)
      .mockResolvedValueOnce({ items: [inactiveSupplier], page: 1, pageSize: 10, total: 1, totalPages: 1 })
      .mockResolvedValueOnce({ items: [], page: 1, pageSize: 10, total: 0, totalPages: 0 });
    vi.mocked(suppliersApi.activate).mockResolvedValueOnce({ ...inactiveSupplier, isActive: true });
    renderSuppliersPage();

    await screen.findByText('Distribuidora Inactiva');
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar por razón social o RUC' }), 'Distribuidora');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Estado' }), 'INACTIVE');
    await userEvent.click(screen.getByRole('button', { name: 'Buscar' }));
    await screen.findByText('Página 1 de 1');
    await userEvent.click(screen.getByRole('button', { name: 'Activar proveedor Distribuidora Inactiva' }));

    expect(await screen.findByText('No hay resultados para estos filtros')).toBeInTheDocument();
    expect(suppliersApi.list).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 10,
      search: 'Distribuidora',
      status: 'INACTIVE',
    });
  });

  it('desactiva solo tras confirmar y actualiza el proveedor mostrado', async () => {
    const updated = { ...activeSupplier, isActive: false };
    vi.mocked(suppliersApi.list)
      .mockResolvedValueOnce(firstPage)
      .mockResolvedValueOnce({ ...firstPage, items: [updated, inactiveSupplier] });
    vi.mocked(suppliersApi.deactivate).mockResolvedValueOnce(updated);
    const { showToast } = renderSuppliersPage();

    await screen.findByText('Distribuidora Activa');
    await userEvent.click(screen.getByRole('button', { name: 'Desactivar proveedor Distribuidora Activa' }));

    await waitFor(() => expect(suppliersApi.deactivate).toHaveBeenCalledOnce());
    expect(suppliersApi.deactivate).toHaveBeenCalledWith(activeSupplier.id);
    expect(await screen.findAllByText('Inactivo')).toHaveLength(2);
    expect(showToast).toHaveBeenCalledWith('Proveedor desactivado correctamente.', 'success');
    expect(suppliersApi.list).toHaveBeenCalledTimes(2);
  });

  it('muestra el error de órdenes pendientes y conserva el estado y el listado', async () => {
    vi.mocked(suppliersApi.deactivate).mockRejectedValueOnce(new ApiError(
      'No se puede desactivar el proveedor porque tiene órdenes pendientes o parcialmente recibidas.',
      409,
      { code: 'SUPPLIER_HAS_PENDING_ORDERS' },
    ));
    const { showToast } = renderSuppliersPage();

    await screen.findByText('Distribuidora Activa');
    await userEvent.click(screen.getByRole('button', { name: 'Desactivar proveedor Distribuidora Activa' }));

    await waitFor(() => expect(showToast).toHaveBeenCalledWith(
      'No se puede desactivar: el proveedor tiene órdenes pendientes o parcialmente recibidas.',
      'error',
    ));
    expect(screen.getByText('Distribuidora Activa')).toBeInTheDocument();
    expect(screen.getByText('Activo')).toBeInTheDocument();
    expect(suppliersApi.list).toHaveBeenCalledOnce();
  });

  it.each([
    [new ApiError('Unauthenticated', 401), 'La sesión venció o ya no está disponible. Inicie sesión nuevamente.'],
    [new ApiError('Forbidden', 403), 'No tiene permiso para desactivar proveedores.'],
    [new ApiError('Missing', 404), 'El proveedor ya no existe. Actualice el listado.'],
    [new ApiError('Inactive', 409, { code: 'SUPPLIER_ALREADY_INACTIVE' }), 'El proveedor ya está inactivo.'],
    [new TypeError('Failed to fetch'), 'Error de conexión. Verifique su conexión e inténtelo nuevamente.'],
    [new ApiError('Internal server error', 500), 'El servidor no pudo desactivar el proveedor. Inténtelo nuevamente más tarde.'],
  ])('muestra un mensaje específico y permite reintentar cuando falla la operación', async (failure, message) => {
    vi.mocked(suppliersApi.deactivate).mockRejectedValueOnce(failure);
    const { showToast } = renderSuppliersPage();

    await screen.findByText('Distribuidora Activa');
    await userEvent.click(screen.getByRole('button', { name: 'Desactivar proveedor Distribuidora Activa' }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(message, 'error'));

    expect(screen.getByRole('button', { name: 'Desactivar proveedor Distribuidora Activa' })).toBeEnabled();
    vi.mocked(suppliersApi.deactivate).mockResolvedValueOnce({ ...activeSupplier, isActive: false });
    await userEvent.click(screen.getByRole('button', { name: 'Desactivar proveedor Distribuidora Activa' }));
    await waitFor(() => expect(suppliersApi.deactivate).toHaveBeenCalledTimes(2));
  });

  it('evita confirmaciones y solicitudes duplicadas con clics repetidos', async () => {
    let finishRequest!: (result: SupplierListResponse['items'][number]) => void;
    vi.mocked(suppliersApi.deactivate).mockReturnValueOnce(new Promise((resolve) => { finishRequest = resolve; }));
    const { confirm, showToast } = renderSuppliersPage();
    let approve!: (accepted: boolean) => void;
    confirm.mockReturnValueOnce(new Promise((resolve) => { approve = resolve; }));

    await screen.findByText('Distribuidora Activa');
    await userEvent.click(screen.getByRole('button', { name: 'Desactivar proveedor Distribuidora Activa' }));
    const processingButton = screen.getByRole('button', { name: 'Desactivar proveedor Distribuidora Activa' });
    expect(processingButton).toBeDisabled();
    expect(processingButton).toHaveTextContent('Procesando…');
    expect(suppliersApi.deactivate).not.toHaveBeenCalled();
    approve(true);

    await waitFor(() => expect(suppliersApi.deactivate).toHaveBeenCalledOnce());
    expect(showToast).not.toHaveBeenCalledWith('Proveedor desactivado correctamente.', 'success');
    finishRequest({ ...activeSupplier, isActive: false });
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Proveedor desactivado correctamente.', 'success'));
  });

  it('retira el proveedor de filtros activos y conserva la paginación al desactivarlo', async () => {
    vi.mocked(suppliersApi.list)
      .mockResolvedValueOnce(firstPage)
      .mockResolvedValueOnce({ items: [activeSupplier], page: 1, pageSize: 10, total: 1, totalPages: 1 })
      .mockResolvedValueOnce({ items: [], page: 1, pageSize: 10, total: 0, totalPages: 0 });
    vi.mocked(suppliersApi.deactivate).mockResolvedValueOnce({ ...activeSupplier, isActive: false });
    renderSuppliersPage();

    await screen.findByText('Distribuidora Activa');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Estado' }), 'ACTIVE');
    await userEvent.click(screen.getByRole('button', { name: 'Buscar' }));
    await screen.findByText('Página 1 de 1');
    await userEvent.click(screen.getByRole('button', { name: 'Desactivar proveedor Distribuidora Activa' }));

    expect(await screen.findByText('No hay resultados para estos filtros')).toBeInTheDocument();
    expect(suppliersApi.list).toHaveBeenLastCalledWith({ page: 1, pageSize: 10, status: 'ACTIVE' });
  });

  it('protege la consulta con suppliers:read mediante el control RBAC compartido', async () => {
    renderSuppliersPage(() => false, true);

    expect(screen.getByRole('alert')).toHaveTextContent('No tiene permisos para realizar esta acción');
    expect(suppliersApi.list).not.toHaveBeenCalled();
  });
});
