import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationsBell } from './notifications-bell';
import type { Notification, NotificationListOptions } from '../types';

const mocks = vi.hoisted(() => ({
  hasPermission: vi.fn(() => true),
  navigate: vi.fn(),
  list: vi.fn(),
  unreadCount: vi.fn(),
  markAsRead: vi.fn(),
  relatedRecord: vi.fn(),
}));

vi.mock('../../auth/auth-context', () => ({ useAuth: () => ({ hasPermission: mocks.hasPermission }) }));
vi.mock('react-router-dom', () => ({ useNavigate: () => mocks.navigate }));
vi.mock('../services/notifications-api', () => ({
  notificationsApi: {
    list: mocks.list,
    unreadCount: mocks.unreadCount,
    markAsRead: mocks.markAsRead,
    relatedRecord: mocks.relatedRecord,
  },
}));

const lowStockNotification: Notification = {
  id: '22222222-2222-4222-8222-222222222222',
  type: { code: 'LOW_STOCK', name: 'Stock mínimo' },
  tipoEntidad: 'PRODUCT',
  entidadId: '33333333-3333-4333-8333-333333333333',
  titulo: 'Stock mínimo alcanzado',
  mensaje: 'Alimento (PR-001) tiene 5 unidades.',
  detalle: null,
  prioridad: 'ALTA',
  fechaEmitida: '2026-12-18T17:00:00.000Z',
  fechaLectura: null,
  leida: false,
  minimumStockAlert: {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    status: 'ACTIVE',
    productCode: 'PR-001',
    productName: 'Alimento',
    stockAtGeneration: 5,
    minimumStockAtGeneration: 5,
    recipientCount: 2,
    currentStock: 5,
    currentMinimumStock: 5,
    generatedAt: '2026-12-18T17:00:00.000Z',
    resolvedAt: null,
  },
};

const generalNotification: Notification = {
  ...lowStockNotification,
  id: '44444444-4444-4444-8444-444444444444',
  type: { code: 'EXPIRATION', name: 'Próximo a vencer' },
  tipoEntidad: 'BATCH',
  titulo: 'Lote próximo a vencer',
  mensaje: 'El lote L-001 está próximo a vencer.',
  minimumStockAlert: null,
};

function filterItems(items: Notification[], options: NotificationListOptions) {
  const filtered = options.readStatus === 'UNREAD'
    ? items.filter(({ leida }) => !leida)
    : options.readStatus === 'READ'
      ? items.filter(({ leida }) => leida)
      : items;
  return filtered.slice(options.skip ?? 0, (options.skip ?? 0) + (options.take ?? 50));
}

describe('NotificationsBell', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasPermission.mockReturnValue(true);
    mocks.list.mockResolvedValue([]);
    mocks.unreadCount.mockResolvedValue({ unreadCount: 0 });
    mocks.markAsRead.mockResolvedValue(lowStockNotification);
    mocks.relatedRecord.mockResolvedValue({ route: '/inventory/products/33333333-3333-4333-8333-333333333333' });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('refreshes the unread badge on focus and refreshes open notices without filtering other types', async () => {
    render(<NotificationsBell />);
    await waitFor(() => expect(mocks.unreadCount).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: /^Notificaciones/ }));
    expect(await screen.findByText('Todavía no tienes notificaciones')).toBeInTheDocument();

    mocks.list.mockResolvedValue([lowStockNotification, generalNotification]);
    mocks.unreadCount.mockResolvedValue({ unreadCount: 2 });
    fireEvent(window, new Event('focus'));

    expect(await screen.findByText('Alimento')).toBeInTheDocument();
    expect(screen.getByText('Código PR-001')).toBeInTheDocument();
    expect(screen.getByText('Lote próximo a vencer')).toBeInTheDocument();
    expect(screen.getAllByLabelText('2 notificaciones no leídas')).toHaveLength(2);
    expect(mocks.list).toHaveBeenCalledTimes(2);
  });

  it('muestra todas, no leídas y leídas; filtrar no cambia estados', async () => {
    const readStockNotification = {
      ...lowStockNotification,
      id: '66666666-6666-4666-8666-666666666666',
      leida: true,
      fechaLectura: '2026-12-18T18:00:00.000Z',
    };
    const serverItems = [lowStockNotification, readStockNotification, generalNotification];
    mocks.list.mockImplementation((options: NotificationListOptions) => Promise.resolve(filterItems(serverItems, options)));
    mocks.unreadCount.mockResolvedValue({ unreadCount: 2 });
    const user = userEvent.setup();
    render(<NotificationsBell />);
    await waitFor(() => expect(mocks.unreadCount).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: /^Notificaciones/ }));

    expect(await screen.findByText('Lote próximo a vencer')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Todas' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: 'No leídas' }));
    expect(await screen.findAllByText('Sin leer')).toHaveLength(2);
    expect(screen.queryByText('Leída')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'No leídas' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: 'Leídas' }));
    expect(await screen.findByText('Leída')).toBeInTheDocument();
    expect(screen.queryByText('Sin leer')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Leídas' })).toHaveAttribute('aria-pressed', 'true');
    expect(serverItems[0].leida).toBe(false);
    expect(serverItems[1].leida).toBe(true);
    expect(mocks.markAsRead).not.toHaveBeenCalled();

    fireEvent(window, new Event('focus'));
    await waitFor(() => expect(mocks.list).toHaveBeenLastCalledWith({ readStatus: 'READ', skip: 0, take: 50 }));
    expect(screen.getByRole('button', { name: 'Leídas' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar notificaciones' }));
    fireEvent.click(screen.getByRole('button', { name: /^Notificaciones/ }));
    await waitFor(() => expect(mocks.list).toHaveBeenLastCalledWith({ readStatus: 'READ', skip: 0, take: 50 }));
    expect(screen.getByRole('button', { name: 'Leídas' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('retira inmediatamente un aviso leído de No leídas, actualiza el contador y conserva el filtro', async () => {
    let serverItems = [lowStockNotification];
    mocks.list.mockImplementation((options: NotificationListOptions) => Promise.resolve(filterItems(serverItems, options)));
    mocks.unreadCount.mockResolvedValue({ unreadCount: 1 });
    mocks.markAsRead.mockImplementation(async (id: string) => {
      const updated = { ...serverItems.find((item) => item.id === id)!, leida: true, fechaLectura: '2026-12-18T18:00:00.000Z' };
      serverItems = serverItems.map((item) => item.id === id ? updated : item);
      return updated;
    });
    const user = userEvent.setup();
    render(<NotificationsBell />);
    await waitFor(() => expect(mocks.unreadCount).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: /^Notificaciones/ }));
    await screen.findByText('Sin leer');
    await user.click(screen.getByRole('button', { name: 'No leídas' }));
    await user.click(screen.getByRole('button', { name: 'Marcar "Stock mínimo alcanzado" como leída' }));

    expect(await screen.findByText('No tienes notificaciones pendientes de lectura')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'No leídas' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('0 notificaciones no leídas')).toHaveTextContent('0 sin leer');

    await user.click(screen.getByRole('button', { name: 'Leídas' }));
    expect(await screen.findByText('Leída')).toBeInTheDocument();
    expect(mocks.markAsRead).toHaveBeenCalledOnce();
  });

  it('carga notificaciones leídas antiguas mediante páginas posteriores al límite inicial', async () => {
    const oldNotifications = Array.from({ length: 125 }, (_, index) => ({
      ...generalNotification,
      id: `77777777-7777-4777-8777-${String(index).padStart(12, '0')}`,
      titulo: `Aviso antiguo ${index}`,
      leida: true,
    }));
    const serverItems = [...oldNotifications].reverse();
    mocks.list.mockImplementation((options: NotificationListOptions) => Promise.resolve(filterItems(serverItems, options)));
    const user = userEvent.setup();
    render(<NotificationsBell />);
    await waitFor(() => expect(mocks.unreadCount).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Notificaciones' }));
    expect(await screen.findByText('Aviso antiguo 124')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Leídas' }));

    await user.click(screen.getByRole('button', { name: 'Cargar más notificaciones' }));
    expect(await screen.findByText('Aviso antiguo 74')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cargar más notificaciones' }));
    expect(await screen.findByText('Aviso antiguo 24')).toBeInTheDocument();
    expect(mocks.list).toHaveBeenCalledWith({ readStatus: 'READ', skip: 50, take: 50 });
    expect(mocks.list).toHaveBeenCalledWith({ readStatus: 'READ', skip: 100, take: 50 });
    expect(screen.getByRole('button', { name: 'Leídas' })).toHaveAttribute('aria-pressed', 'true');
  }, 15_000);

  it('polls every 60 seconds only while the page is visible and clears the timer', async () => {
    vi.useFakeTimers();
    const clearInterval = vi.spyOn(window, 'clearInterval');
    const view = render(<NotificationsBell />);

    await act(async () => {
      await Promise.resolve();
    });
    expect(mocks.unreadCount).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(mocks.unreadCount).toHaveBeenCalledTimes(2);

    view.unmount();
    expect(clearInterval).toHaveBeenCalledOnce();
    clearInterval.mockRestore();
  });

  it('hides the bell without permission and distinguishes expired session from network failure', async () => {
    mocks.hasPermission.mockReturnValue(false);
    const view = render(<NotificationsBell />);
    expect(screen.queryByRole('button', { name: 'Notificaciones' })).not.toBeInTheDocument();
    view.unmount();

    mocks.hasPermission.mockReturnValue(true);
    mocks.list.mockRejectedValueOnce(Object.assign(new Error('Sesión vencida'), { status: 401 }));
    const sessionView = render(<NotificationsBell />);
    fireEvent.click(screen.getByRole('button', { name: 'Notificaciones' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Tu sesión expiró. Inicia sesión nuevamente para ver tus notificaciones.');
    sessionView.unmount();

    mocks.list.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    render(<NotificationsBell />);
    fireEvent.click(screen.getByRole('button', { name: 'Notificaciones' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudieron cargar las notificaciones. Inténtalo nuevamente.');
  });
});
