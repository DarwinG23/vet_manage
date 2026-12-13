import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { inventoryApi } from '../services/inventory-api';
import type { LowStockAlert } from '../types';
import './low-stock-alerts-page.css';

type AlertsState =
  | { status: 'loading' }
  | { status: 'success'; alerts: LowStockAlert[] }
  | { status: 'error'; message: string };

function loadErrorMessage(cause: unknown) {
  const error = (cause && typeof cause === 'object' ? cause : {}) as { status?: number };
  if (error.status === 401) return 'Tu sesión expiró. Inicia sesión nuevamente para continuar.';
  if (error.status === 403) return 'No tienes permiso para consultar las alertas de stock bajo.';
  return 'No se pudieron consultar las alertas. Inténtalo nuevamente';
}

export function LowStockAlertsPage() {
  const [state, setState] = useState<AlertsState>({ status: 'loading' });
  const requestVersion = useRef(0);

  const loadAlerts = useCallback(async () => {
    const requestId = ++requestVersion.current;
    setState({ status: 'loading' });
    try {
      const alerts = await inventoryApi.listLowStockAlerts();
      if (requestId === requestVersion.current) setState({ status: 'success', alerts });
    } catch (cause) {
      if (requestId === requestVersion.current) {
        setState({ status: 'error', message: loadErrorMessage(cause) });
      }
    }
  }, []);

  useEffect(() => {
    const requestId = ++requestVersion.current;
    inventoryApi.listLowStockAlerts().then((alerts) => {
      if (requestId === requestVersion.current) setState({ status: 'success', alerts });
    }).catch((cause: unknown) => {
      if (requestId === requestVersion.current) {
        setState({ status: 'error', message: loadErrorMessage(cause) });
      }
    });
    return () => { requestVersion.current += 1; };
  }, []);

  return (
    <section className="inventory-page low-stock-alerts-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">Inventario</span>
          <h2>Alertas de stock bajo</h2>
          <p>Productos con existencias disponibles iguales o inferiores al stock mínimo configurado.</p>
        </div>
        <div className="low-stock-alerts-page__actions">
          <Link className="button button--ghost" to="/inventory/products">Productos</Link>
          <button
            className="button button--secondary"
            type="button"
            onClick={() => void loadAlerts()}
            disabled={state.status === 'loading'}
          >
            {state.status === 'loading' ? 'Consultando…' : state.status === 'error' ? 'Reintentar' : 'Actualizar'}
          </button>
        </div>
      </div>

      <div className="catalog-card low-stock-alerts-page__card">
        {state.status === 'loading' && (
          <p className="empty-state" role="status">Consultando alertas de stock bajo…</p>
        )}

        {state.status === 'error' && (
          <p className="empty-state low-stock-alerts-page__error" role="alert">{state.message}</p>
        )}

        {state.status === 'success' && state.alerts.length === 0 && (
          <p className="empty-state" role="status">No hay productos con alertas de stock bajo</p>
        )}

        {state.status === 'success' && state.alerts.length > 0 && (
          <div className="low-stock-alerts-page__table-wrap">
            <table className="product-table low-stock-alerts-page__table" aria-label="Alertas de stock bajo">
              <thead>
                <tr>
                  <th scope="col">Código</th>
                  <th scope="col">Producto</th>
                  <th scope="col">Stock disponible</th>
                  <th scope="col">Stock mínimo</th>
                  <th scope="col">Estado</th>
                </tr>
              </thead>
              <tbody>
                {state.alerts.map((alert) => (
                  <tr key={alert.id}>
                    <td><span className="code-pill">{alert.code}</span></td>
                    <td><strong>{alert.name}</strong></td>
                    <td className="low-stock-alerts-page__quantity">{alert.availableStock}</td>
                    <td className="low-stock-alerts-page__quantity">{alert.minimumStock}</td>
                    <td><span className="tag tag-orange">Requiere reposición</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
