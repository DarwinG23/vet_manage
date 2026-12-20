import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AuthContext } from '../../modules/auth/auth-context';
import { AppShell } from './app-shell';

vi.mock('../../modules/notifications/components/notifications-bell', () => ({
  NotificationsBell: () => null,
}));

function renderNavigation(permissions: string[]) {
  const auth = {
    status: 'authenticated' as const,
    session: null,
    login: vi.fn(),
    logout: vi.fn(),
    hasPermission: (permission: string) => permissions.includes(permission),
  };

  return render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={['/inventory/low-stock-alerts']}>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="inventory/low-stock-alerts" element={<p>Alertas</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe('AppShell inventory navigation (HU-04)', () => {
  it('adds the stock alert screen while retaining product navigation for inventory readers', () => {
    renderNavigation(['inventory:read']);

    expect(screen.getByRole('link', { name: 'Alertas de stock bajo' })).toHaveAttribute('href', '/inventory/low-stock-alerts');
    expect(screen.getByRole('link', { name: 'Productos' })).toHaveAttribute('href', '/inventory/products');
    expect(screen.getByText('Alertas')).toBeInTheDocument();
  });

  it('hides the alert navigation entry without inventory:read', () => {
    renderNavigation([]);

    expect(screen.queryByRole('link', { name: 'Alertas de stock bajo' })).not.toBeInTheDocument();
  });

  it('shows the expired-lots report only to users with inventory:read-reports', () => {
    const { unmount } = renderNavigation(['inventory:read']);
    expect(screen.queryByRole('link', { name: 'Reporte de lotes caducados' })).not.toBeInTheDocument();
    unmount();

    renderNavigation(['inventory:read-reports']);
    expect(screen.getByRole('link', { name: 'Reporte de lotes caducados' }))
      .toHaveAttribute('href', '/inventory/reports/expired-batches');
  });
});
