import { useEffect, useId, useRef, useState } from 'react';
import { ArrowRightIcon, CheckIcon, InfoIcon } from '../../../common/components/icons';
import type { Notification, NotificationReadFilter } from '../types';
import './notifications-panel.css';

type PanelState = 'loading' | 'error' | 'success';

type NotificationsPanelProps = {
  id?: string;
  state: PanelState;
  loadError: string | null;
  notifications: Notification[];
  unreadCount: number;
  readFilter: NotificationReadFilter;
  hasMore: boolean;
  loadingMore: boolean;
  loadMoreError: string | null;
  onRetry: () => void;
  onReadFilterChange: (filter: NotificationReadFilter) => void;
  onLoadMore: () => void;
  onClose: () => void;
  onMarkAsRead: (notification: Notification) => Promise<void>;
  onOpenRelated: (notification: Notification) => Promise<void>;
};

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('es-EC', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'America/Guayaquil',
  }).format(date);
}

function errorMessage(cause: unknown, fallback: string) {
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

type CurrentStockValues = { stock: number; minimumStock: number };

function isValidQuantity(value: number | null): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function currentStockValues(alert: NonNullable<Notification['minimumStockAlert']>): CurrentStockValues | null {
  if (!isValidQuantity(alert.currentStock) || !isValidQuantity(alert.currentMinimumStock)) return null;
  return { stock: alert.currentStock, minimumStock: alert.currentMinimumStock };
}

function unitsToResolveAlert(alert: NonNullable<Notification['minimumStockAlert']>, current: CurrentStockValues | null) {
  if (alert.status !== 'ACTIVE' || !current || current.stock > current.minimumStock) return null;
  return current.minimumStock - current.stock + 1;
}

function hasHistoricalDifference(alert: NonNullable<Notification['minimumStockAlert']>, current: CurrentStockValues) {
  return alert.stockAtGeneration !== current.stock
    || alert.minimumStockAtGeneration !== current.minimumStock;
}

function relatedRecordError(cause: unknown, isStockAlert: boolean) {
  const error = (cause && typeof cause === 'object' ? cause : {}) as { status?: number };
  if (isStockAlert && error.status === 404) return 'El producto relacionado ya no está disponible.';
  return errorMessage(cause, 'No se pudo abrir el registro relacionado.');
}

export function NotificationsPanel({
  id,
  state,
  loadError,
  notifications,
  unreadCount,
  readFilter,
  hasMore,
  loadingMore,
  loadMoreError,
  onRetry,
  onReadFilterChange,
  onLoadMore,
  onClose,
  onMarkAsRead,
  onOpenRelated,
}: NotificationsPanelProps) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  useEffect(() => {
    const handleDialogKeys = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;

      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialogRef.current?.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current?.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleDialogKeys, true);
    return () => document.removeEventListener('keydown', handleDialogKeys, true);
  }, [onClose]);

  async function markAsRead(notification: Notification) {
    setBusyId(notification.id);
    setActionError(null);
    try {
      await onMarkAsRead(notification);
    } catch (cause) {
      setActionError(errorMessage(cause, 'No se pudo marcar la notificación como leída.'));
    } finally {
      setBusyId(null);
    }
  }

  async function openRelated(notification: Notification) {
    setBusyId(notification.id);
    setActionError(null);
    try {
      await onOpenRelated(notification);
    } catch (cause) {
      setActionError(relatedRecordError(cause, Boolean(notification.minimumStockAlert)));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div
      className="notifications-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        id={id}
        ref={dialogRef}
        className="notifications-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="notifications-header">
          <div>
            <span className="eyebrow">Tienda · Inventario</span>
            <h2 id={titleId}>Notificaciones</h2>
          </div>
          <div className="notifications-header__actions">
            <span className="notifications-count" aria-label={`${unreadCount} notificaciones no leídas`}>
              {unreadCount} sin leer
            </span>
            <button
              ref={closeRef}
              className="modal-card__close"
              type="button"
              aria-label="Cerrar notificaciones"
              onClick={onClose}
            >
              ×
            </button>
          </div>
        </header>

        <div className="notifications-filters" role="group" aria-label="Filtrar notificaciones por lectura">
          {([
            ['ALL', 'Todas'],
            ['UNREAD', 'No leídas'],
            ['READ', 'Leídas'],
          ] as const).map(([filter, label]) => (
            <button
              key={filter}
              className={`notifications-filter${readFilter === filter ? ' notifications-filter--active' : ''}`}
              type="button"
              aria-pressed={readFilter === filter}
              onClick={() => onReadFilterChange(filter)}
            >
              {label}
            </button>
          ))}
        </div>

        {state === 'loading' && (
          <p className="notifications-state" role="status" aria-busy="true">
            Cargando notificaciones…
          </p>
        )}

        {state === 'error' && (
          <div className="notifications-state notifications-state--error" role="alert">
            <p>{loadError ?? 'No se pudieron cargar las notificaciones.'}</p>
            <button className="button button--secondary button--small" type="button" onClick={onRetry}>
              Reintentar
            </button>
          </div>
        )}

        {state === 'success' && notifications.length === 0 && (
          <div className="notifications-empty" role="status">
            <span className="notifications-empty__icon" aria-hidden="true"><InfoIcon size={20} /></span>
            <strong>
              {readFilter === 'ALL' && 'Todavía no tienes notificaciones'}
              {readFilter === 'UNREAD' && 'No tienes notificaciones pendientes de lectura'}
              {readFilter === 'READ' && 'Todavía no tienes notificaciones leídas'}
            </strong>
          </div>
        )}

        {state === 'success' && notifications.length > 0 && (
          <ul className="notifications-list" aria-label="Historial de notificaciones">
          {notifications.map((notification) => {
              const isStockAlert = notification.type.code === 'LOW_STOCK' && Boolean(notification.minimumStockAlert);
              const stockAlert = isStockAlert ? notification.minimumStockAlert : null;
              const busy = busyId === notification.id;
              return (
                <li
                  key={notification.id}
                  className={`notification-item${notification.leida ? '' : ' notification-item--unread'}`}
                >
                  <div className="notification-item__heading">
                    <h3 className="notification-item__title">{notification.titulo}</h3>
                    <div className="notification-item__states">
                      {stockAlert && (
                        <span
                          className={`notification-stock-alert__status notification-stock-alert__status--${stockAlert.status.toLowerCase()}`}
                        >
                          {stockAlert.status === 'ACTIVE' ? 'Activa' : 'Resuelta'}
                        </span>
                      )}
                      <span className={`notification-item__badge notification-item__badge--${notification.leida ? 'read' : 'unread'}`}>
                        {notification.leida ? 'Leída' : 'Sin leer'}
                      </span>
                    </div>
                  </div>

                  {stockAlert && (
                    <StockMinimumSummary
                      alert={stockAlert}
                      expanded={expandedId === notification.id}
                      onToggleHistory={() => setExpandedId(expandedId === notification.id ? null : notification.id)}
                    />
                  )}

                  <div className="notification-item__meta">
                    {stockAlert ? (
                      <time dateTime={stockAlert.generatedAt}>
                        Generada {formatDate(stockAlert.generatedAt)}
                      </time>
                    ) : (
                      <time dateTime={notification.fechaEmitida}>{formatDate(notification.fechaEmitida)}</time>
                    )}
                    {stockAlert?.resolvedAt && (
                      <time dateTime={stockAlert.resolvedAt}>
                        Resuelta {formatDate(stockAlert.resolvedAt)}
                      </time>
                    )}
                    {!stockAlert && <span>{notification.type.name}</span>}
                    {!stockAlert && (
                      <span className={`notification-item__priority notification-item__priority--${notification.prioridad.toLowerCase()}`}>
                        Prioridad {notification.prioridad.toLowerCase()}
                      </span>
                    )}
                  </div>

                  {!stockAlert && (
                    <>
                      <p className="notification-item__message">{notification.mensaje}</p>

                      {notification.detalle && (
                        <div className="notification-item__detail">
                          <button
                            className="text-button"
                            type="button"
                            aria-expanded={expandedId === notification.id}
                            aria-label={`${expandedId === notification.id ? 'Ocultar' : 'Ver'} detalle de "${notification.titulo}"`}
                            onClick={() => setExpandedId(expandedId === notification.id ? null : notification.id)}
                          >
                            {expandedId === notification.id ? 'Ocultar detalle' : 'Ver detalle'}
                          </button>
                          {expandedId === notification.id && <p>{notification.detalle}</p>}
                        </div>
                      )}
                    </>
                  )}

                  <div className="notification-item__actions">
                    {!notification.leida && (
                      <button
                        className="button button--secondary button--small"
                        type="button"
                        aria-label={`Marcar "${notification.titulo}" como leída`}
                        disabled={busy}
                        onClick={() => void markAsRead(notification)}
                      >
                        <CheckIcon size={14} />
                        {busy ? 'Marcando…' : 'Marcar como leída'}
                      </button>
                    )}
                    <button
                      className="button button--ghost button--small"
                      type="button"
                      aria-label={stockAlert
                        ? `Abrir producto ${stockAlert.productCode}`
                        : `Abrir registro relacionado de "${notification.titulo}"`}
                      disabled={busy}
                      onClick={() => void openRelated(notification)}
                    >
                      <ArrowRightIcon size={14} />
                      {stockAlert ? 'Ver producto' : 'Ver registro relacionado'}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {state === 'success' && hasMore && (
          <div className="notifications-load-more" aria-busy={loadingMore}>
            {loadMoreError && <p className="notifications-action-error" role="alert">{loadMoreError}</p>}
            <button
              className="button button--secondary"
              type="button"
              disabled={loadingMore}
              onClick={onLoadMore}
            >
              {loadingMore ? 'Cargando más…' : 'Cargar más notificaciones'}
            </button>
          </div>
        )}

        {actionError && (
          <p className="notifications-action-error" role="alert">{actionError}</p>
        )}
      </section>
    </div>
  );
}

function StockMinimumSummary({
  alert,
  expanded,
  onToggleHistory,
}: {
  alert: NonNullable<Notification['minimumStockAlert']>;
  expanded: boolean;
  onToggleHistory: () => void;
}) {
  const current = currentStockValues(alert);
  const unitsNeeded = unitsToResolveAlert(alert, current);
  const historyDiffers = current !== null && hasHistoricalDifference(alert, current);
  const historyId = `${alert.id}-history`;

  return (
    <section className="notification-stock-alert" aria-label="Resumen de stock mínimo">
      <div className="notification-stock-alert__identity">
        <strong>{alert.productName}</strong>
        <span className="notification-stock-alert__code">Código {alert.productCode}</span>
      </div>

      {current ? (
        <dl className="notification-stock-alert__quantities">
          <div className="notification-stock-alert__quantity">
            <dt>Existencias actuales</dt>
            <dd>{current.stock} <span>{current.stock === 1 ? 'unidad' : 'unidades'}</span></dd>
          </div>
          <div className="notification-stock-alert__quantity">
            <dt>Stock mínimo</dt>
            <dd>{current.minimumStock} <span>{current.minimumStock === 1 ? 'unidad' : 'unidades'}</span></dd>
          </div>
        </dl>
      ) : (
        <>
          <p className="notification-stock-alert__unavailable" role="status">
            No se pudo consultar el stock actual. Se muestran los valores al generar la alerta.
          </p>
          <dl className="notification-stock-alert__quantities notification-stock-alert__quantities--historical">
            <div className="notification-stock-alert__quantity">
              <dt>Existencias al generar</dt>
              <dd>{alert.stockAtGeneration} <span>{alert.stockAtGeneration === 1 ? 'unidad' : 'unidades'}</span></dd>
            </div>
            <div className="notification-stock-alert__quantity">
              <dt>Mínimo al generar</dt>
              <dd>{alert.minimumStockAtGeneration} <span>{alert.minimumStockAtGeneration === 1 ? 'unidad' : 'unidades'}</span></dd>
            </div>
          </dl>
        </>
      )}

      {unitsNeeded !== null && (
        <p className="notification-stock-alert__action">
          Necesitas reponer al menos <strong>{unitsNeeded} {unitsNeeded === 1 ? 'unidad' : 'unidades'}</strong> para resolver esta alerta.
        </p>
      )}

      {alert.status === 'ACTIVE' && current && current.stock > current.minimumStock && (
        <p className="notification-stock-alert__stale" role="status">
          El stock actual ya supera el mínimo; el estado de la alerta está pendiente de actualizarse.
        </p>
      )}

      {historyDiffers && (
        <div className="notification-item__detail notification-stock-alert__history">
          <button
            className="text-button"
            type="button"
            aria-expanded={expanded}
            aria-controls={expanded ? historyId : undefined}
            aria-label={`${expanded ? 'Ocultar' : 'Consultar'} cantidades al generar para ${alert.productName}`}
            onClick={onToggleHistory}
          >
            {expanded ? 'Ocultar valores al generar' : 'Consultar valores al generar'}
          </button>
          {expanded && (
            <div id={historyId} className="notification-stock-alert__historical-values" role="region" aria-label="Valores históricos de stock">
              <p>En ese momento había <strong>{alert.stockAtGeneration} {alert.stockAtGeneration === 1 ? 'unidad' : 'unidades'}</strong>.</p>
              <p>El stock mínimo era <strong>{alert.minimumStockAtGeneration} {alert.minimumStockAtGeneration === 1 ? 'unidad' : 'unidades'}</strong>.</p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
