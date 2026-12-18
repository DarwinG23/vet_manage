import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { BellIcon } from '../../../common/components/icons';
import { useAuth } from '../../auth/auth-context';
import { notificationsApi } from '../services/notifications-api';
import type { Notification, NotificationReadFilter } from '../types';
import { NotificationsPanel } from './notifications-panel';

type PanelState = 'loading' | 'error' | 'success';

const NOTIFICATION_PAGE_SIZE = 50;

function deduplicateNotifications(items: Notification[]) {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

function loadErrorMessage(cause: unknown) {
  const error = (cause && typeof cause === 'object' ? cause : {}) as { status?: number };
  if (error.status === 401) return 'Tu sesión expiró. Inicia sesión nuevamente para ver tus notificaciones.';
  if (error.status === 403) return 'No tienes permiso para consultar las notificaciones.';
  return 'No se pudieron cargar las notificaciones. Inténtalo nuevamente.';
}

function loadMoreErrorMessage(cause: unknown) {
  const error = (cause && typeof cause === 'object' ? cause : {}) as { status?: number };
  if (error.status === 401) return 'Tu sesión expiró. Inicia sesión nuevamente para continuar.';
  if (error.status === 403) return 'No tienes permiso para consultar más notificaciones.';
  return 'No se pudieron cargar más notificaciones. Inténtalo nuevamente.';
}

export function NotificationsBell() {
  const { hasPermission } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<PanelState>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [readFilter, setReadFilter] = useState<NotificationReadFilter>('ALL');
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const notificationsRef = useRef<Notification[]>([]);
  const readFilterRef = useRef<NotificationReadFilter>('ALL');
  const requestRef = useRef<{ version: number; promise: Promise<void> } | null>(null);
  const pageRequestsRef = useRef(new Map<string, Promise<Notification[]>>());
  const listVersionRef = useRef(0);
  const loadedPageCountRef = useRef(0);
  const loadingMoreRef = useRef(false);
  const unreadCountVersionRef = useRef(0);
  const unreadCountRequestRef = useRef<Promise<void> | null>(null);
  const mountedRef = useRef(false);
  const openRef = useRef(open);
  const panelId = useId();

  const updateNotifications = useCallback((items: Notification[]) => {
    notificationsRef.current = items;
    setNotifications(items);
  }, []);

  const fetchPage = useCallback((filter: NotificationReadFilter, skip: number) => {
    const key = `${filter}:${skip}`;
    const current = pageRequestsRef.current.get(key);
    if (current) return current;

    let request: Promise<Notification[]>;
    request = notificationsApi.list({ readStatus: filter, skip, take: NOTIFICATION_PAGE_SIZE })
      .finally(() => {
        if (pageRequestsRef.current.get(key) === request) pageRequestsRef.current.delete(key);
      });
    pageRequestsRef.current.set(key, request);
    return request;
  }, []);

  const refreshNotifications = useCallback((filter: NotificationReadFilter, reset = false): Promise<void> => {
    if (!mountedRef.current) return Promise.resolve();

    if (reset) {
      readFilterRef.current = filter;
      listVersionRef.current += 1;
      pageRequestsRef.current.clear();
      updateNotifications([]);
      loadedPageCountRef.current = 0;
      setHasMore(false);
      setLoadMoreError(null);
      setLoadError(null);
      setState('loading');
    }

    const version = listVersionRef.current;
    if (requestRef.current?.version === version) return requestRef.current.promise;
    const pageCount = Math.max(1, loadedPageCountRef.current);

    let request: Promise<void>;
    const operation = (async () => {
      try {
        const pages = await Promise.all(
          Array.from({ length: pageCount }, (_, index) => fetchPage(filter, index * NOTIFICATION_PAGE_SIZE)),
        );
        if (!mountedRef.current || version !== listVersionRef.current || filter !== readFilterRef.current) return;

        updateNotifications(deduplicateNotifications(pages.flat()));
        loadedPageCountRef.current = pageCount;
        setHasMore(pages[pages.length - 1]?.length === NOTIFICATION_PAGE_SIZE);
        setLoadMoreError(null);
        setLoadError(null);
        setState('success');
      } catch (cause) {
        if (mountedRef.current && version === listVersionRef.current && filter === readFilterRef.current) {
          setLoadError(loadErrorMessage(cause));
          setState('error');
        }
      }
    })();

    request = operation.finally(() => {
      if (requestRef.current?.promise === request) requestRef.current = null;
    });
    requestRef.current = { version, promise: request };
    return request;
  }, [fetchPage, updateNotifications]);

  const refreshUnreadCount = useCallback(() => {
    if (!mountedRef.current) return Promise.resolve();
    if (unreadCountRequestRef.current) return unreadCountRequestRef.current;
    const version = unreadCountVersionRef.current;

    let request: Promise<void>;
    request = notificationsApi.unreadCount()
      .then((count) => {
        if (mountedRef.current && version === unreadCountVersionRef.current) setUnreadCount(count.unreadCount);
      })
      .catch(() => undefined)
      .finally(() => {
        if (unreadCountRequestRef.current === request) unreadCountRequestRef.current = null;
      });
    unreadCountRequestRef.current = request;
    return request;
  }, []);

  const changeReadFilter = useCallback((filter: NotificationReadFilter) => {
    if (filter === readFilterRef.current) return;
    readFilterRef.current = filter;
    setReadFilter(filter);
    void refreshNotifications(filter, true);
  }, [refreshNotifications]);

  const loadMore = useCallback(async () => {
    if (!mountedRef.current || loadingMoreRef.current || !hasMore) return;
    const filter = readFilterRef.current;
    const version = listVersionRef.current;
    const skip = notificationsRef.current.length;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setLoadMoreError(null);

    try {
      const page = await fetchPage(filter, skip);
      if (!mountedRef.current || version !== listVersionRef.current || filter !== readFilterRef.current) return;

      const items = deduplicateNotifications([...notificationsRef.current, ...page]);
      updateNotifications(items);
      loadedPageCountRef.current = Math.max(loadedPageCountRef.current, Math.ceil(items.length / NOTIFICATION_PAGE_SIZE));
      setHasMore(page.length === NOTIFICATION_PAGE_SIZE);
    } catch (cause) {
      if (mountedRef.current && version === listVersionRef.current && filter === readFilterRef.current) {
        setLoadMoreError(loadMoreErrorMessage(cause));
      }
    } finally {
      loadingMoreRef.current = false;
      if (mountedRef.current) setLoadingMore(false);
    }
  }, [fetchPage, hasMore, updateNotifications]);

  useEffect(() => {
    mountedRef.current = true;
    void refreshUnreadCount();
    return () => { mountedRef.current = false; };
  }, [refreshUnreadCount]);

  useEffect(() => {
    if (!open) return;
    void refreshNotifications(readFilterRef.current);
    void refreshUnreadCount();
  }, [open, refreshNotifications, refreshUnreadCount]);

  useEffect(() => {
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'hidden') return;
      void refreshUnreadCount();
      if (openRef.current) void refreshNotifications(readFilterRef.current);
    };
    const refreshOnVisibility = () => {
      if (document.visibilityState === 'visible') refreshWhenVisible();
    };

    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshOnVisibility);
    const interval = window.setInterval(refreshWhenVisible, 60_000);

    return () => {
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshOnVisibility);
      window.clearInterval(interval);
    };
  }, [refreshNotifications, refreshUnreadCount]);

  if (!hasPermission('inventory:read')) return null;

  function toggle() {
    const nextOpen = !openRef.current;
    openRef.current = nextOpen;
    if (nextOpen) setState('loading');
    setOpen(nextOpen);
  }

  function close() {
    openRef.current = false;
    setOpen(false);
    triggerRef.current?.focus();
  }

  async function markAsRead(notification: Notification) {
    const updated = await notificationsApi.markAsRead(notification.id);
    if (!notification.leida && updated.leida) {
      unreadCountVersionRef.current += 1;
      setUnreadCount((current) => Math.max(0, current - 1));
    }

    const filter = readFilterRef.current;
    listVersionRef.current += 1;
    pageRequestsRef.current.clear();
    if (filter === 'UNREAD') {
      updateNotifications(notificationsRef.current.filter((item) => item.id !== updated.id));
    } else {
      updateNotifications(notificationsRef.current.map((item) => (item.id === updated.id ? updated : item)));
    }
    await refreshNotifications(filter);
  }

  async function openRelated(notification: Notification) {
    const record = await notificationsApi.relatedRecord(notification.id);
    openRef.current = false;
    setOpen(false);
    navigate(record.route);
  }

  return (
    <>
      <button
        ref={triggerRef}
        className={`sidebar-link notifications-trigger${open ? ' sidebar-link--active' : ''}`}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={toggle}
      >
        <BellIcon size={18} />
        <span>Notificaciones</span>
        {unreadCount > 0 && (
          <span className="notifications-badge" aria-label={`${unreadCount} notificaciones no leídas`}>
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && createPortal(
        <NotificationsPanel
          id={panelId}
          state={state}
          loadError={loadError}
          notifications={notifications}
          unreadCount={unreadCount}
          readFilter={readFilter}
          hasMore={hasMore}
          loadingMore={loadingMore}
          loadMoreError={loadMoreError}
          onRetry={() => { void refreshNotifications(readFilterRef.current, true); void refreshUnreadCount(); }}
          onReadFilterChange={changeReadFilter}
          onLoadMore={() => { void loadMore(); }}
          onClose={close}
          onMarkAsRead={markAsRead}
          onOpenRelated={openRelated}
        />,
        document.body,
      )}
    </>
  );
}
