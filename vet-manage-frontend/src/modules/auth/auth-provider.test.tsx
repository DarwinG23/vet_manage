import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionToken } from '../../infrastructure/api/session-token';
import { AuthProvider } from './auth-provider';
import { RequireAuth } from './components/require-auth';

vi.mock('../../infrastructure/api/session-token', () => ({
  sessionToken: {
    refresh: vi.fn(), onExpired: vi.fn(() => vi.fn()), onRefreshed: vi.fn(() => vi.fn()),
    set: vi.fn(), clear: vi.fn(), expire: vi.fn(), unavailable: vi.fn(),
    onUnavailable: vi.fn(() => vi.fn()), get: vi.fn(),
  },
}));

describe('AuthProvider · HU-24', () => {
  beforeEach(() => vi.clearAllMocks());

  it('blocks protected routes and reports identity outage while recovering the session', async () => {
    vi.mocked(sessionToken.refresh).mockRejectedValue(new Error('El servicio no responde'));
    render(<MemoryRouter initialEntries={['/inventory/products']}>
      <AuthProvider><Routes><Route element={<RequireAuth />}>
        <Route path="/inventory/products" element={<p>Inventario protegido</p>} />
      </Route></Routes></AuthProvider>
    </MemoryRouter>);

    expect(await screen.findByRole('alert')).toHaveTextContent('El servicio de usuarios no está disponible. Intente más tarde');
    expect(screen.queryByText('Inventario protegido')).not.toBeInTheDocument();
  });
});
