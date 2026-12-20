import { useState } from 'react';
import { inventoryApi } from '../services/inventory-api';

type ReportState = 'idle' | 'generating' | 'empty' | 'downloaded' | 'error';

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

export function ExpiredBatchesReportPage() {
  const [state, setState] = useState<ReportState>('idle');
  const [error, setError] = useState('');

  async function generateReport() {
    setState('generating');
    setError('');
    try {
      const result = await inventoryApi.downloadExpiredBatchesReport();
      if (result.kind === 'empty') {
        setState('empty');
        return;
      }
      downloadPdf(result.blob);
      setState('downloaded');
    } catch (cause) {
      setError(reportErrorMessage(cause));
      setState('error');
    }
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
            disabled={state === 'generating'}
          >
            {state === 'generating' ? 'Generando reporte…' : 'Generar reporte de lotes caducados'}
          </button>
        </div>
        {state === 'empty' && (
          <p className="empty-state" role="status">No hay lotes caducados con unidades disponibles</p>
        )}
        {state === 'downloaded' && (
          <p className="empty-state" role="status">El PDF del reporte de lotes caducados se descargó correctamente.</p>
        )}
        {state === 'error' && <p className="empty-state" role="alert">{error}</p>}
      </div>
    </section>
  );
}
