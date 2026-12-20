import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext } from '../../auth/auth-context';
import { RequirePermission } from '../../auth/components/require-permission';
import { inventoryApi } from '../services/inventory-api';
import { ExpiredBatchesReportPage } from './expired-batches-report-page';

vi.mock('../services/inventory-api', () => ({
  inventoryApi: {
    downloadExpiredBatchesReport: vi.fn(),
    listExpiredBatchesReportHistory: vi.fn(),
    confirmSavedExpiredBatchesReport: vi.fn(),
    cancelPreparedExpiredBatchesReport: vi.fn(),
  },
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
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(inventoryApi.listExpiredBatchesReportHistory).mockResolvedValue([]);
    vi.mocked(inventoryApi.confirmSavedExpiredBatchesReport).mockResolvedValue({ id: 'run-new' });
    vi.mocked(inventoryApi.cancelPreparedExpiredBatchesReport).mockResolvedValue(null);
    Reflect.deleteProperty(window, 'showSaveFilePicker');
  });

  it('en navegadores sin selector registra el reporte al pulsar Guardar PDF', async () => {
    const user = userEvent.setup();
    const latest = {
      id: 'run-new', generatedAt: '2026-12-20T18:30:00.000Z', managerName: 'María Pérez', lotCount: 2, totalUnits: 14,
    };
    vi.mocked(inventoryApi.downloadExpiredBatchesReport).mockResolvedValue({
      kind: 'pdf', blob: new Blob(['%PDF-1.4'], { type: 'application/pdf' }), confirmationId: 'confirmation-1',
    });
    vi.mocked(inventoryApi.listExpiredBatchesReportHistory)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([latest]);
    const createObjectURL = vi.fn().mockReturnValue('blob:expired-report');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
    let downloadedName = '';
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloadedName = this.download;
    });

    renderPage();
    await screen.findByText('Todavía no se han generado reportes de lotes caducados.');
    await user.click(screen.getByRole('button', { name: 'Generar reporte de lotes caducados' }));

    expect(inventoryApi.downloadExpiredBatchesReport).toHaveBeenCalledOnce();
    expect(await screen.findByText('El PDF está listo. El historial se actualizará cuando confirmemos que quedó guardado.')).toBeInTheDocument();
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(inventoryApi.confirmSavedExpiredBatchesReport).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Guardar PDF' }));
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
    expect(downloadedName).toBe('reporte-lotes-caducados.pdf');
    expect(await screen.findByText('Último reporte generado')).toBeInTheDocument();
    expect(screen.getByText(/Gerente: María Pérez/)).toBeInTheDocument();
    expect(screen.getByText('2 lotes caducados · 14 unidades reportadas')).toBeInTheDocument();
    expect(inventoryApi.confirmSavedExpiredBatchesReport).toHaveBeenCalledWith('confirmation-1');
    expect(inventoryApi.listExpiredBatchesReportHistory).toHaveBeenCalledTimes(2);
  });

  it('muestra el mensaje de aceptación cuando no hay lotes caducados con existencias', async () => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.downloadExpiredBatchesReport).mockResolvedValue({
      kind: 'empty', message: 'No hay lotes caducados con unidades disponibles',
    });
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Generar reporte de lotes caducados' }));

    expect(await screen.findByText('No hay lotes caducados con unidades disponibles')).toBeInTheDocument();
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

  it('muestra fecha, gerente y totales del historial persistido de generaciones', async () => {
    vi.mocked(inventoryApi.listExpiredBatchesReportHistory).mockResolvedValue([{
      id: 'run-1', generatedAt: '2026-12-20T18:00:00.000Z', managerName: 'María Pérez', lotCount: 3, totalUnits: 171,
    }]);
    renderPage();

    const table = await screen.findByRole('table', { name: 'Historial de reportes de lotes caducados' });
    expect(screen.queryByText('Trazabilidad')).not.toBeInTheDocument();
    expect(table).toHaveTextContent('María Pérez');
    expect(table).toHaveTextContent('3');
    expect(table).toHaveTextContent('171');
  });

  it('cancelar antes de guardar descarta el reporte sin crear historial', async () => {
    const user = userEvent.setup();
    vi.mocked(inventoryApi.downloadExpiredBatchesReport).mockResolvedValue({
      kind: 'pdf', blob: new Blob(['%PDF-1.4'], { type: 'application/pdf' }), confirmationId: 'confirmation-cancel',
    });
    const createObjectURL = vi.fn().mockReturnValue('blob:cancel-report');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    renderPage();

    await screen.findByText('Todavía no se han generado reportes de lotes caducados.');
    await user.click(screen.getByRole('button', { name: 'Generar reporte de lotes caducados' }));
    await user.click(await screen.findByRole('button', { name: 'Cancelar' }));

    expect(await screen.findByText('El reporte se canceló y no se registró en el historial.')).toBeInTheDocument();
    expect(inventoryApi.confirmSavedExpiredBatchesReport).not.toHaveBeenCalled();
    expect(inventoryApi.cancelPreparedExpiredBatchesReport).toHaveBeenCalledWith('confirmation-cancel');
    expect(inventoryApi.listExpiredBatchesReportHistory).toHaveBeenCalledOnce();
    expect(screen.queryByText('Último reporte generado')).not.toBeInTheDocument();
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it('registra tras completar el guardado real con el selector del navegador', async () => {
    const user = userEvent.setup();
    const latest = {
      id: 'run-new', generatedAt: '2026-12-20T18:30:00.000Z', managerName: 'María Pérez', lotCount: 2, totalUnits: 14,
    };
    const blob = new Blob(['%PDF-1.4'], { type: 'application/pdf' });
    const write = vi.fn().mockResolvedValue(undefined);
    const close = vi.fn().mockResolvedValue(undefined);
    const showSaveFilePicker = vi.fn().mockResolvedValue({ createWritable: vi.fn().mockResolvedValue({ write, close }) });
    Object.defineProperty(window, 'showSaveFilePicker', { configurable: true, value: showSaveFilePicker });
    vi.mocked(inventoryApi.downloadExpiredBatchesReport).mockResolvedValue({
      kind: 'pdf', blob, confirmationId: 'confirmation-saved',
    });
    vi.mocked(inventoryApi.listExpiredBatchesReportHistory)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([latest]);
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLDivElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView });
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Generar reporte de lotes caducados' }));
    await user.click(await screen.findByRole('button', { name: 'Guardar PDF' }));

    expect(showSaveFilePicker).toHaveBeenCalledWith({
      suggestedName: 'reporte-lotes-caducados.pdf',
      types: [{ description: 'Documento PDF', accept: { 'application/pdf': ['.pdf'] } }],
    });
    expect(write).toHaveBeenCalledWith(blob);
    expect(close).toHaveBeenCalledOnce();
    expect(inventoryApi.confirmSavedExpiredBatchesReport).toHaveBeenCalledWith('confirmation-saved');
    expect(await screen.findByText('Último reporte generado')).toBeInTheDocument();
    expect(screen.getByText('2 lotes caducados · 14 unidades reportadas')).toBeInTheDocument();
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
  });

  it('no registra el reporte cuando se cancela el selector de guardado', async () => {
    const user = userEvent.setup();
    const showSaveFilePicker = vi.fn().mockRejectedValue(new DOMException('Cancelado', 'AbortError'));
    Object.defineProperty(window, 'showSaveFilePicker', { configurable: true, value: showSaveFilePicker });
    vi.mocked(inventoryApi.downloadExpiredBatchesReport).mockResolvedValue({
      kind: 'pdf', blob: new Blob(['%PDF-1.4'], { type: 'application/pdf' }), confirmationId: 'confirmation-picker-cancel',
    });
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Generar reporte de lotes caducados' }));
    await user.click(await screen.findByRole('button', { name: 'Guardar PDF' }));

    expect(await screen.findByText(/Guardado cancelado\. No se registró el reporte/)).toBeInTheDocument();
    expect(inventoryApi.confirmSavedExpiredBatchesReport).not.toHaveBeenCalled();
    expect(inventoryApi.listExpiredBatchesReportHistory).toHaveBeenCalledOnce();
  });
});
