import { useCallback, useEffect, useRef, useState } from 'react';
import { inventoryApi } from '../services/inventory-api';
import type { ExpiredBatchesReportHistoryItem } from '../types';

type ReportState = 'idle' | 'generating' | 'prepared' | 'saving' | 'confirming' | 'confirm-error' | 'empty' | 'downloaded' | 'cancelled' | 'error';
type HistoryState = 'loading' | 'ready' | 'error';
type PreparedReport = { blob: Blob; confirmationId: string };

type SaveFileHandle = {
  createWritable: () => Promise<{
    write: (data: Blob) => Promise<void>;
    close: () => Promise<void>;
    abort?: () => Promise<void>;
  }>;
};

type WindowWithSavePicker = Window & {
  showSaveFilePicker?: (options: {
    suggestedName: string;
    types: Array<{ description: string; accept: Record<string, string[]> }>;
  }) => Promise<SaveFileHandle>;
};

function downloadPdf(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'reporte-lotes-caducados.pdf';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function reportErrorMessage(cause: unknown) {
  const error = (cause && typeof cause === 'object' ? cause : {}) as { status?: number; message?: string };
  if (error.status === 401) return 'Tu sesión expiró. Inicia sesión nuevamente para continuar.';
  if (error.status === 403) return 'No tienes permiso para generar reportes de inventario.';
  if (cause instanceof TypeError || !error.message) return 'No se pudo generar el reporte. Comprueba tu conexión e inténtalo de nuevo.';
  return error.message;
}

function isSavePickerCancelled(cause: unknown) {
  return cause !== null && typeof cause === 'object' && 'name' in cause && cause.name === 'AbortError';
}

export function ExpiredBatchesReportPage() {
  const [state, setState] = useState<ReportState>('idle');
  const [error, setError] = useState('');
  const [saveNotice, setSaveNotice] = useState('');
  const [preparedReport, setPreparedReport] = useState<PreparedReport | null>(null);
  const [history, setHistory] = useState<ExpiredBatchesReportHistoryItem[]>([]);
  const [historyState, setHistoryState] = useState<HistoryState>('loading');
  const historySection = useRef<HTMLDivElement>(null);

  const loadHistory = useCallback(async () => {
    try {
      return await inventoryApi.listExpiredBatchesReportHistory();
    } catch {
      return null;
    }
  }, []);

  const refreshHistory = useCallback(async () => {
    setHistoryState('loading');
    const loaded = await loadHistory();
    if (loaded === null) {
      setHistoryState('error');
    } else {
      setHistory(loaded);
      setHistoryState('ready');
    }
    return loaded;
  }, [loadHistory]);

  useEffect(() => {
    let active = true;
    void loadHistory().then((loaded) => {
      if (!active) return;
      if (loaded === null) {
        setHistoryState('error');
      } else {
        setHistory(loaded);
        setHistoryState('ready');
      }
    });
    return () => {
      active = false;
    };
  }, [loadHistory]);

  async function generateReport() {
    setState('generating');
    setError('');
    setSaveNotice('');
    try {
      const result = await inventoryApi.downloadExpiredBatchesReport();
      if (result.kind === 'empty') {
        setState('empty');
        return;
      }
      setPreparedReport({ blob: result.blob, confirmationId: result.confirmationId });
      setState('prepared');
    } catch (cause) {
      setError(reportErrorMessage(cause));
      setState('error');
    }
  }

  async function confirmSavedReport() {
    if (!preparedReport) return;
    setState('confirming');
    setError('');
    try {
      await inventoryApi.confirmSavedExpiredBatchesReport(preparedReport.confirmationId);
      setPreparedReport(null);
      setSaveNotice('');
      setState('downloaded');
      await refreshHistory();
      historySection.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    } catch {
      setError('El PDF se guardó, pero no se pudo registrar. Reintenta para guardar la confirmación en el historial.');
      setState('confirm-error');
    }
  }

  async function savePreparedReport() {
    if (!preparedReport) return;
    setError('');
    setState('saving');
    setSaveNotice('');
    const savePickerWindow = window as WindowWithSavePicker;
    if (!savePickerWindow.showSaveFilePicker) {
      try {
        downloadPdf(preparedReport.blob);
        await confirmSavedReport();
      } catch {
        setError('No se pudo iniciar la descarga. El reporte sigue pendiente y no se ha registrado.');
        setState('prepared');
      }
      return;
    }

    try {
      const file = await savePickerWindow.showSaveFilePicker({
        suggestedName: 'reporte-lotes-caducados.pdf',
        types: [{ description: 'Documento PDF', accept: { 'application/pdf': ['.pdf'] } }],
      });
      const writable = await file.createWritable();
      try {
        await writable.write(preparedReport.blob);
        await writable.close();
      } catch (cause) {
        await writable.abort?.().catch(() => undefined);
        throw cause;
      }
      await confirmSavedReport();
    } catch (cause) {
      if (isSavePickerCancelled(cause)) {
        setSaveNotice('Guardado cancelado. No se registró el reporte en el historial. Puedes volver a intentarlo o descartarlo.');
        setState('prepared');
        return;
      }
      setError('No se pudo guardar el PDF. El reporte sigue pendiente y no se ha registrado.');
      setState('prepared');
    }
  }

  async function cancelPreparedReport() {
    if (!preparedReport) return;
    const { confirmationId } = preparedReport;
    setPreparedReport(null);
    setError('');
    setSaveNotice('');
    setState('cancelled');
    await inventoryApi.cancelPreparedExpiredBatchesReport(confirmationId).catch(() => undefined);
  }

  return (
    <section className="inventory-page expired-batches-report-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">Inventario · Reportes</span>
          <h2>Reporte de lotes caducados</h2>
          <p>Genera un PDF de los lotes caducados que todavía tienen unidades disponibles.</p>
        </div>
      </div>

      <div className="catalog-card" aria-labelledby="expired-batches-report-title">
        <div className="catalog-card__heading">
          <div>
            <span className="eyebrow">Inventario</span>
            <h3 id="expired-batches-report-title">Lotes que requieren retiro</h3>
            <p>El reporte incluye lotes caducados con existencias y no modifica el inventario.</p>
          </div>
        </div>
        <div className="form-actions">
          <button
            className="button button--primary"
            type="button"
            onClick={() => void generateReport()}
            disabled={state === 'generating' || preparedReport !== null}
          >
            {state === 'generating' ? 'Generando reporte…' : preparedReport ? 'Termina o cancela el reporte pendiente' : 'Generar reporte de lotes caducados'}
          </button>
        </div>
        {state === 'prepared' && preparedReport && (
          <>
            <p className="empty-state" role="status">
              {saveNotice || 'El PDF está listo. El historial se actualizará cuando confirmemos que quedó guardado.'}
            </p>
            {error && <p className="empty-state" role="alert">{error}</p>}
            <div className="form-actions">
              <button className="button button--primary" type="button" onClick={() => void savePreparedReport()}>
                Guardar PDF
              </button>
              <button className="button button--secondary" type="button" onClick={() => void cancelPreparedReport()}>
                Cancelar
              </button>
            </div>
          </>
        )}
        {state === 'saving' && <p className="empty-state" role="status">Guardando el PDF…</p>}
        {state === 'confirming' && <p className="empty-state" role="status">Registrando el reporte guardado…</p>}
        {state === 'confirm-error' && (
          <div className="empty-state" role="alert">
            <p>{error}</p>
            <button className="button button--secondary button--small" type="button" onClick={() => void confirmSavedReport()}>
              Reintentar registro
            </button>
          </div>
        )}
        {state === 'empty' && (
          <p className="empty-state" role="status">No hay lotes caducados con unidades disponibles</p>
        )}
        {state === 'downloaded' && (
          <p className="empty-state" role="status">El PDF del reporte de lotes caducados se descargó correctamente.</p>
        )}
        {state === 'cancelled' && (
          <p className="empty-state" role="status">El reporte se canceló y no se registró en el historial.</p>
        )}
        {state === 'error' && <p className="empty-state" role="alert">{error}</p>}
      </div>

      <div ref={historySection} className="catalog-card expired-batches-report-history" aria-labelledby="expired-batches-report-history-title">
        <div className="catalog-card__heading">
          <div>
            <h3 id="expired-batches-report-history-title">Historial de reportes generados</h3>
            <p>Consulta cuándo se generó cada PDF, quién lo generó y los totales incluidos.</p>
          </div>
          <button
            className="button button--secondary button--small"
            type="button"
            onClick={() => void refreshHistory()}
            disabled={historyState === 'loading'}
          >
            {historyState === 'loading' ? 'Actualizando…' : 'Actualizar historial'}
          </button>
        </div>
        {history.length > 0 && (
          <div className="batch-entry-summary expired-batches-report-page__latest" role="status">
            <strong>Último reporte generado</strong>
            <span>
              <time dateTime={history[0].generatedAt}>{new Date(history[0].generatedAt).toLocaleString('es-EC')}</time>
              {' · Gerente: '}{history[0].managerName}
            </span>
            <span>{history[0].lotCount} lotes caducados · {history[0].totalUnits} unidades reportadas</span>
          </div>
        )}
        {historyState === 'loading' && <p className="empty-state" role="status">Cargando historial de reportes…</p>}
        {historyState === 'error' && (
          <div className="empty-state" role="alert">
            <p>No se pudo cargar el historial de reportes.</p>
            <button
              className="button button--ghost button--small"
              type="button"
              onClick={() => void refreshHistory()}
            >Reintentar</button>
          </div>
        )}
        {historyState === 'ready' && history.length === 0 && (
          <p className="empty-state" role="status">Todavía no se han generado reportes de lotes caducados.</p>
        )}
        {historyState === 'ready' && history.length > 0 && (
          <div className="product-table-wrap">
            <table className="product-table" aria-label="Historial de reportes de lotes caducados">
              <thead><tr>
                <th scope="col">Fecha y hora de generación</th>
                <th scope="col">Gerente</th>
                <th scope="col">Lotes caducados</th>
                <th scope="col">Unidades caducadas</th>
              </tr></thead>
              <tbody>{history.map((report) => (
                <tr key={report.id}>
                  <td><time dateTime={report.generatedAt}>{new Date(report.generatedAt).toLocaleString('es-EC')}</time></td>
                  <td>{report.managerName}</td>
                  <td>{report.lotCount}</td>
                  <td>{report.totalUnits}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
