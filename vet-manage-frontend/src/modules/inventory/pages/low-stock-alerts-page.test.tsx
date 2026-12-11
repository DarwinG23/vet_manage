import { render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext } from '../../auth/auth-context';
import { RequirePermission } from '../../auth/components/require-permission';
import { inventoryApi } from '../services/inventory-api';
import type { LowStockAlert } from '../types';
import { LowStockAlertsPage } from './low-stock-alerts-page';

vi.mock('../services/inventory-api', () => ({
  inventoryApi: { listLowStockAlerts: vi.fn() },
}));

const dogFood: LowStockAlert = {
  id: 'product-1', code: 'PR-001', name: 'Alimento para perro', availableStock: 8, minimumStock: 10,
};
const catLitter: LowStockAlert = {
  id: 'product-2', code: 'PR-002', name: 'Arena para gato', availableStock: 3, minimumStock: 5,
};

function renderPage(permissions: string[] = ['inventory:read'], strictMode = false) {
  const auth = {
    status: 'authenticated' as const,
    session: null,
    login: vi.fn(),
    logout: vi.fn(),
    hasPermission: (permission: string) => permissions.includes(permission),
  };
  const page = (
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={['/inventory/low-stock-alerts']}>
        <Routes>
          <Route
            path="/inventory/low-stock-alerts"
            element={<RequirePermission permission="inventory:read"><LowStockAlertsPage /></RequirePermission>}
          />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>
  );
  return render(strictMode ? <StrictMode>{page}</StrictMode> : page);
}

describe('LowStockAlertsPage (HU-04)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(inventoryApi.listLowStockAlerts).mockResolvedValue([]);
  });

  it('muestra la pantalla de alertas y consulta el endpoint real a través del servicio', async () => {
    renderPage();

    expect(screen.getByRole('heading', { name: 'Alertas de stock bajo' })).toBeInTheDocument();
    await screen.findByText('No hay productos con alertas de stock bajo');
    expect(inventoryApi.listLowStockAlerts).toHaveBeenCalledOnce();
  });

  it('muestra código, nombre, stock disponible y mínimo para un producto bajo el mínimo', async () => {
    vi.mocked(inventoryApi.listLowStockAlerts).mockResolvedValue([dogFood]);

    renderPage();

    const table = await screen.findByRole('table', { name: 'Alertas de stock bajo' });
    expect(table).toHaveTextContent('PR-001');
    expect(table).toHaveTextContent('Alimento para perro');
    expect(table).toHaveTextContent('8');
    expect(table).toHaveTextContent('10');
    expect(table).toHaveTextContent('Requiere reposición');
  });

  it('muestra la igualdad al mínimo y varios productos sin mezclar sus cantidades', async () => {
    vi.mocked(inventoryApi.listLowStockAlerts).mockResolvedValue([
      { ...dogFood, availableStock: 10 }, catLitter,
    ]);

    renderPage();

    const table = await screen.findByRole('table', { name: 'Alertas de stock bajo' });
    const rows = table.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('PR-001');
    expect(rows[0]).toHaveTextContent('10');
    expect(rows[0]).toHaveTextContent('Alimento para perro');
    expect(rows[1]).toHaveTextContent('PR-002');
    expect(rows[1]).toHaveTextContent('Arena para gato');
    expect(rows[1]).toHaveTextContent('3');
    expect(rows[1]).toHaveTextContent('5');
  });

  it('distingue una lista vacía de un error de consulta', async () => {
    renderPage();

    expect(await screen.findByText('No hay productos con alertas de stock bajo')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('anuncia el estado de carga y evita repetir la consulta mientras está pendiente', async () => {
    let resolveRequest!: (alerts: LowStockAlert[]) => void;
    vi.mocked(inventoryApi.listLowStockAlerts).mockImplementationOnce(
      () => new Promise((resolve) => { resolveRequest = resolve; }),
    );
    const user = userEvent.setup();
    renderPage();

    expect(screen.getByRole('status')).toHaveTextContent('Consultando alertas de stock bajo');
    const refresh = screen.getByRole('button', { name: 'Consultando…' });
    expect(refresh).toBeDisabled();
    await user.click(refresh);
    expect(inventoryApi.listLowStockAlerts).toHaveBeenCalledOnce();

    resolveRequest([dogFood]);
    expect(await screen.findByText('Alimento para perro')).toBeInTheDocument();
  });

  it('permite reintentar un error de conexión y elimina el error al completar la consulta', async () => {
    vi.mocked(inventoryApi.listLowStockAlerts)
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce([dogFood]);
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudieron consultar las alertas. Inténtalo nuevamente');
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Alimento para perro')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(inventoryApi.listLowStockAlerts).toHaveBeenCalledTimes(2);
  });

  it('muestra el mensaje existente de sesión vencida', async () => {
    vi.mocked(inventoryApi.listLowStockAlerts).mockRejectedValue({ status: 401 });

    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('Tu sesión expiró. Inicia sesión nuevamente para continuar.');
  });

  it('muestra el acceso denegado del servidor sin exponer detalles internos', async () => {
    vi.mocked(inventoryApi.listLowStockAlerts).mockRejectedValue({ status: 403, message: 'internal detail' });

    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('No tienes permiso para consultar las alertas de stock bajo.');
    expect(screen.queryByText('internal detail')).not.toBeInTheDocument();
  });

  it('bloquea la ruta por falta de inventory:read antes de llamar a la API', () => {
    renderPage([]);

    expect(screen.getByRole('alert')).toHaveTextContent('No tiene permisos para realizar esta acción');
    expect(inventoryApi.listLowStockAlerts).not.toHaveBeenCalled();
  });

  it('actualiza cantidades con una nueva respuesta y reemplaza los datos anteriores', async () => {
    vi.mocked(inventoryApi.listLowStockAlerts)
      .mockResolvedValueOnce([dogFood])
      .mockResolvedValueOnce([{ ...dogFood, availableStock: 4 }]);
    const user = userEvent.setup();
    renderPage();

    const table = await screen.findByRole('table', { name: 'Alertas de stock bajo' });
    expect(table).toHaveTextContent('8');
    await user.click(screen.getByRole('button', { name: 'Actualizar' }));
    const updatedTable = await screen.findByRole('table', { name: 'Alertas de stock bajo' });
    await waitFor(() => expect(updatedTable).toHaveTextContent('4'));
    expect(updatedTable).not.toHaveTextContent('8');
    expect(inventoryApi.listLowStockAlerts).toHaveBeenCalledTimes(2);
  });

  it('ignora la respuesta tardía de una consulta anterior', async () => {
    let resolveOlderRequest!: (alerts: LowStockAlert[]) => void;
    vi.mocked(inventoryApi.listLowStockAlerts)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOlderRequest = resolve; }))
      .mockResolvedValueOnce([{ ...dogFood, availableStock: 4 }]);

    renderPage(['inventory:read'], true);

    const table = await screen.findByRole('table', { name: 'Alertas de stock bajo' });
    expect(table).toHaveTextContent('4');
    resolveOlderRequest([dogFood]);
    await waitFor(() => expect(table).toHaveTextContent('4'));
    expect(table).not.toHaveTextContent('8');
  });
});
