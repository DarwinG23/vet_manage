import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NotificationsPanel } from './notifications-panel';
import type { Notification } from '../types';

const notification: Notification = {
  id: '22222222-2222-4222-8222-222222222222',
  type: { code: 'LOW_STOCK', name: 'Stock mínimo' },
  tipoEntidad: 'PRODUCT',
  entidadId: '33333333-3333-4333-8333-333333333333',
  titulo: 'Stock mínimo alcanzado',
  mensaje: 'Alimento para perro (PR-001): hay 5 unidades y el mínimo es 5.',
  detalle: 'Existencias al generar: 5. Mínimo al generar: 5.',
  prioridad: 'ALTA',
  fechaEmitida: '2026-11-19T10:00:00.000Z',
  fechaLectura: null,
  leida: false,
  minimumStockAlert: {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    status: 'ACTIVE',
    productCode: 'PR-001',
    productName: 'Alimento para perro',
    stockAtGeneration: 5,
    minimumStockAtGeneration: 5,
    recipientCount: 2,
    currentStock: 5,
    currentMinimumStock: 5,
    generatedAt: '2026-11-19T10:00:00.000Z',
    resolvedAt: null,
  },
};

const readNotification: Notification = {
  ...notification,
  leida: true,
  fechaLectura: '2026-11-19T11:00:00.000Z',
};

const otherNotification: Notification = {
  ...notification,
  id: '44444444-4444-4444-8444-444444444444',
  type: { code: 'EXPIRATION', name: 'Próximo a vencer' },
  tipoEntidad: 'BATCH',
  titulo: 'Lote próximo a vencer',
  mensaje: 'El lote L-001 está próximo a vencer.',
  detalle: 'Vence pronto.',
  minimumStockAlert: null,
};

function renderPanel(overrides: Partial<ComponentProps<typeof NotificationsPanel>> = {}) {
  const props: ComponentProps<typeof NotificationsPanel> = {
    state: 'success',
    loadError: null,
    notifications: [notification],
    unreadCount: 1,
    readFilter: 'ALL',
    hasMore: false,
    loadingMore: false,
    loadMoreError: null,
    onRetry: vi.fn(),
    onReadFilterChange: vi.fn(),
    onLoadMore: vi.fn(),
    onClose: vi.fn(),
    onMarkAsRead: vi.fn().mockResolvedValue(undefined),
    onOpenRelated: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  const view = render(<NotificationsPanel {...props} />);
  return { ...view, props };
}

function notificationWithCurrentStock(
  stock: number,
  minimumStock: number,
  alertOverrides: Partial<NonNullable<Notification['minimumStockAlert']>> = {},
): Notification {
  return {
    ...notification,
    minimumStockAlert: {
      ...notification.minimumStockAlert!,
      currentStock: stock,
      currentMinimumStock: minimumStock,
      ...alertOverrides,
    },
  };
}

function expectRestockMessage(quantity: number) {
  const message = document.querySelector('.notification-stock-alert__action');
  expect(message).toHaveTextContent(
    `Necesitas reponer al menos ${quantity} ${quantity === 1 ? 'unidad' : 'unidades'} para resolver esta alerta.`,
  );
}

afterEach(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 });
});

describe('NotificationsPanel', () => {
  it('muestra producto, código, stock vigente, fecha y acciones sin repetir texto ni prioridad', () => {
    const { container } = renderPanel();

    expect(screen.getByRole('heading', { name: 'Notificaciones' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Stock mínimo alcanzado' })).toBeInTheDocument();
    expect(screen.getByText('Alimento para perro')).toBeInTheDocument();
    expect(screen.getByText('Código PR-001')).toBeInTheDocument();
    expect(screen.getByText('Activa')).toBeInTheDocument();
    expect(screen.getByText('Sin leer')).toBeInTheDocument();
    expect(screen.getByText('Existencias actuales')).toBeInTheDocument();
    expect(screen.getByText('Stock mínimo', { selector: 'dt' })).toBeInTheDocument();
    expect(document.querySelectorAll('.notification-stock-alert__quantity dd')).toHaveLength(2);
    expectRestockMessage(1);
    expect(screen.queryByText(notification.mensaje)).not.toBeInTheDocument();
    expect(screen.queryByText(notification.detalle!)).not.toBeInTheDocument();
    expect(screen.queryByText('Prioridad alta')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /cantidades al generar/i })).not.toBeInTheDocument();

    const time = container.querySelector('time');
    expect(time).toHaveAttribute('datetime', '2026-11-19T10:00:00.000Z');
    expect(time).toHaveTextContent(/^Generada/);
    expect(screen.getByRole('button', { name: 'Abrir producto PR-001' })).toHaveTextContent('Ver producto');
  });

  it.each([
    { minimum: 8, stock: 5, needed: 4 },
    { minimum: 5, stock: 5, needed: 1 },
    { minimum: 5, stock: 0, needed: 6 },
  ])('calcula $needed unidades para mínimo $minimum y stock $stock', ({ minimum, stock, needed }) => {
    renderPanel({ notifications: [notificationWithCurrentStock(stock, minimum)] });

    expectRestockMessage(needed);
  });

  it('no calcula unidades por reponer para una alerta resuelta', () => {
    const resolved = notificationWithCurrentStock(8, 5, {
      status: 'RESOLVED',
      resolvedAt: '2026-11-20T10:00:00.000Z',
    });
    renderPanel({ notifications: [resolved] });

    expect(screen.getByText('Resuelta')).toBeInTheDocument();
    expect(document.querySelector('.notification-stock-alert__action')).toBeNull();
    expect(document.querySelector('time[datetime="2026-11-20T10:00:00.000Z"]')).toBeInTheDocument();
  });

  it.each([
    { currentStock: null, currentMinimumStock: 5 },
    { currentStock: -1, currentMinimumStock: 5 },
    { currentStock: 3, currentMinimumStock: 5.5 },
  ])('usa solo el histórico si el stock actual falta o no es válido', ({ currentStock, currentMinimumStock }) => {
    const unavailable = {
      ...notification,
      minimumStockAlert: {
        ...notification.minimumStockAlert!,
        stockAtGeneration: 3,
        minimumStockAtGeneration: 5,
        currentStock,
        currentMinimumStock,
      },
    };
    renderPanel({ notifications: [unavailable] });

    expect(screen.getByText(/No se pudo consultar el stock actual/)).toBeInTheDocument();
    expect(screen.getByText('Existencias al generar')).toBeInTheDocument();
    expect(screen.getByText('Mínimo al generar')).toBeInTheDocument();
    expect(screen.queryByText('Existencias actuales')).not.toBeInTheDocument();
    expect(screen.queryByText('Stock mínimo', { selector: 'dt' })).not.toBeInTheDocument();
    expect(document.querySelector('.notification-stock-alert__action')).toBeNull();
  });

  it('mantiene los valores históricos en un detalle solo si difieren de los actuales', async () => {
    const changed = notificationWithCurrentStock(5, 8, {
      stockAtGeneration: 3,
      minimumStockAtGeneration: 5,
    });
    const user = userEvent.setup();
    renderPanel({ notifications: [changed] });

    expect(document.querySelector('.notification-stock-alert__quantities dd')).toHaveTextContent('5 unidades');
    expect(screen.queryByText('Existencias al generar')).not.toBeInTheDocument();
    expectRestockMessage(4);

    await user.click(screen.getByRole('button', { name: 'Consultar cantidades al generar para Alimento para perro' }));
    const history = screen.getByRole('region', { name: 'Valores históricos de stock' });
    expect(history).toHaveTextContent('3 unidades');
    expect(history).toHaveTextContent('5 unidades');
  });

  it('mantiene lectura y resolución como estados independientes', async () => {
    const readActive = {
      ...readNotification,
      minimumStockAlert: { ...notification.minimumStockAlert!, status: 'ACTIVE' as const },
    };
    renderPanel({ notifications: [readActive], unreadCount: 0 });

    expect(screen.getByText('Leída')).toBeInTheDocument();
    expect(screen.getByText('Activa')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Marcar "Stock mínimo alcanzado" como leída' })).not.toBeInTheDocument();
  });

  it('al marcar como leída conserva la alerta activa', async () => {
    const { props, rerender } = renderPanel();

    await userEvent.click(screen.getByRole('button', { name: 'Marcar "Stock mínimo alcanzado" como leída' }));
    expect(props.onMarkAsRead).toHaveBeenCalledWith(notification);

    rerender(
      <NotificationsPanel {...props} notifications={[readNotification]} unreadCount={0} />,
    );

    expect(screen.getByText('Leída')).toBeInTheDocument();
    expect(screen.getByText('Activa')).toBeInTheDocument();
  });

  it('mantiene el foco con teclado y permite consultar el histórico', async () => {
    const changed = notificationWithCurrentStock(5, 8, {
      stockAtGeneration: 3,
      minimumStockAtGeneration: 5,
    });
    const user = userEvent.setup();
    renderPanel({ notifications: [changed] });
    const close = screen.getByRole('button', { name: 'Cerrar notificaciones' });
    const last = screen.getByRole('button', { name: 'Abrir producto PR-001' });
    const allFilter = screen.getByRole('button', { name: 'Todas' });
    const unreadFilter = screen.getByRole('button', { name: 'No leídas' });
    const readFilter = screen.getByRole('button', { name: 'Leídas' });
    const historyToggle = screen.getByRole('button', { name: 'Consultar cantidades al generar para Alimento para perro' });

    last.focus();
    await user.keyboard('{Tab}');
    expect(document.activeElement).toBe(close);

    close.focus();
    await user.keyboard('{Shift>}{Tab}{/Shift}');
    expect(document.activeElement).toBe(last);

    close.focus();
    await user.keyboard('{Tab}');
    expect(document.activeElement).toBe(allFilter);
    await user.keyboard('{Tab}');
    expect(document.activeElement).toBe(unreadFilter);
    await user.keyboard('{Tab}');
    expect(document.activeElement).toBe(readFilter);
    await user.keyboard('{Tab}');
    expect(document.activeElement).toBe(historyToggle);
    await user.keyboard('{Enter}');
    expect(screen.getByRole('region', { name: 'Valores históricos de stock' })).toBeInTheDocument();
  });

  it('abre el producto relacionado', async () => {
    const { props } = renderPanel();

    await userEvent.click(screen.getByRole('button', { name: 'Abrir producto PR-001' }));

    expect(props.onOpenRelated).toHaveBeenCalledWith(notification);
  });

  it('explica claramente cuando el producto relacionado ya no está disponible', async () => {
    const onOpenRelated = vi.fn().mockRejectedValue(Object.assign(
      new Error('El registro relacionado no está disponible'),
      { status: 404 },
    ));
    renderPanel({ onOpenRelated });

    await userEvent.click(screen.getByRole('button', { name: 'Abrir producto PR-001' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('El producto relacionado ya no está disponible.');
  });

  it('conserva mensajes, prioridad y detalle para otros tipos de HU-30', async () => {
    const user = userEvent.setup();
    renderPanel({ notifications: [otherNotification] });

    expect(screen.getByText('Lote próximo a vencer')).toBeInTheDocument();
    expect(screen.getByText('Próximo a vencer')).toBeInTheDocument();
    expect(screen.getByText('Prioridad alta')).toBeInTheDocument();
    expect(screen.getByText('El lote L-001 está próximo a vencer.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ver detalle de "Lote próximo a vencer"' }));
    expect(screen.getByText('Vence pronto.')).toBeInTheDocument();
  });

  it.each([320, 160])('mantiene filtros, cantidades y acciones en un viewport estrecho de %i px', (width) => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
    renderPanel();

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Todas' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'No leídas' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Leídas' })).toBeVisible();
    expect(screen.getByText('Existencias actuales')).toBeInTheDocument();
    expect(screen.getByText('Stock mínimo', { selector: 'dt' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Abrir producto PR-001' })).toBeVisible();
  });

  it('muestra un estado vacío cuando el usuario no tiene notificaciones', () => {
    renderPanel({ notifications: [], unreadCount: 0 });

    expect(screen.getByText('Todavía no tienes notificaciones')).toBeInTheDocument();
    expect(screen.getByLabelText('0 notificaciones no leídas')).toHaveTextContent('0 sin leer');
  });

  it.each([
    { filter: 'UNREAD' as const, message: 'No tienes notificaciones pendientes de lectura' },
    { filter: 'READ' as const, message: 'Todavía no tienes notificaciones leídas' },
  ])('muestra un estado vacío útil para el filtro $filter', ({ filter, message }) => {
    renderPanel({ notifications: [], unreadCount: 0, readFilter: filter });

    expect(screen.getByRole('status')).toHaveTextContent(message);
    expect(screen.getByRole('button', { name: filter === 'UNREAD' ? 'No leídas' : 'Leídas' }))
      .toHaveAttribute('aria-pressed', 'true');
  });

  it('conserva el historial al cerrar y volver a abrir el panel', () => {
    const first = renderPanel({ notifications: [readNotification], unreadCount: 0 });
    expect(screen.getByText('Leída')).toBeInTheDocument();
    first.unmount();

    renderPanel({ notifications: [readNotification], unreadCount: 0 });

    expect(screen.getByText('Leída')).toBeInTheDocument();
    expect(screen.getByText('Stock mínimo alcanzado')).toBeInTheDocument();
  });

  it('anuncia carga y error, y permite reintentar', async () => {
    const { props, rerender } = renderPanel({ state: 'loading', notifications: [] });

    expect(screen.getByRole('status')).toHaveTextContent('Cargando notificaciones');
    rerender(<NotificationsPanel {...props} state="error" notifications={[]} />);

    expect(screen.getByRole('alert')).toHaveTextContent('No se pudieron cargar las notificaciones');
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(props.onRetry).toHaveBeenCalledOnce();
  });
});
