import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext } from '../../auth/auth-context';
import { RequirePermission } from '../../auth/components/require-permission';
import { inventoryApi } from '../services/inventory-api';
import { ExpiredBatchesReportPage } from './expired-batches-report-page';

vi.mock('../services/inventory-api', () => ({
  inventoryApi: { downloadExpiredBatchesReport: vi.fn() },
}));

function renderPage(permissions = ['inventory:read-reports']) {
  const auth = {
    status: 'authenticated' as const,
    session: null,
    login: vi.fn(),
    logout: vi.fn(),
    hasPermission: (permission: string) => permissions.includes(permission),
  };
  return render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={['/inventory/reports/expired-batches']}>
        <Routes>
          <Route path="/inventory/reports/expired-batches" element={(
            <RequirePermission permission="inventory:read-reports">
              <ExpiredBatchesReportPage />
            </RequirePermission>
          )} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe('ExpiredBatchesReportPage HU-14', () => {
  beforeEach(() => vi.clearAllMocks());

  it('genera y descarga el PDF desde la opción solicitada', async () => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.downloadExpiredBatchesReport).mockResolvedValue({
      kind: 'pdf', blob: new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
    });
    const createObjectURL = vi.fn().mockReturnValue('blob:expired-report');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
    let downloadedName = '';
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloadedName = this.download;
    });

    renderPage();
    await user.click(screen.getByRole('button', { name: 'Generar reporte de lotes caducados' }));

    expect(inventoryApi.downloadExpiredBatchesReport).toHaveBeenCalledOnce();
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
    expect(downloadedName).toBe('reporte-lotes-caducados.pdf');
    expect(await screen.findByRole('status')).toHaveTextContent('El PDF del reporte de lotes caducados se descargó correctamente.');
  });

  it('muestra el mensaje de aceptación cuando no hay lotes caducados con existencias', async () => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.downloadExpiredBatchesReport).mockResolvedValue({
      kind: 'empty', message: 'No hay lotes caducados con unidades disponibles',
    });
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Generar reporte de lotes caducados' }));

    expect(await screen.findByRole('status')).toHaveTextContent('No hay lotes caducados con unidades disponibles');
  });

  it('muestra el error de acceso denegado del servidor', async () => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.downloadExpiredBatchesReport).mockRejectedValue({ status: 403 });
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Generar reporte de lotes caducados' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('No tienes permiso para generar reportes de inventario.');
  });

  it('no muestra ni ejecuta la acción sin inventory:read-reports', () => {
    renderPage([]);

    expect(screen.getByRole('alert')).toHaveTextContent('No tiene permisos para realizar esta acción');
    expect(inventoryApi.downloadExpiredBatchesReport).not.toHaveBeenCalled();
  });
});
