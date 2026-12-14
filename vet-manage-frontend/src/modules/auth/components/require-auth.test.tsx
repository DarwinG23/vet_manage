import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AuthContext } from '../auth-context';
import { RequireAuth } from './require-auth';

describe('RequireAuth · HU-24', () => {
  it('blocks the protected page and explains when central identity is unavailable', () => {
    render(<MemoryRouter initialEntries={['/inventory/products']}>
      <AuthContext.Provider value={{
        status: 'unavailable' as never, session: null, login: vi.fn(), logout: vi.fn(),
        hasPermission: () => false,
      }}>
        <Routes><Route element={<RequireAuth />}>
          <Route path="/inventory/products" element={<p>Inventario protegido</p>} />
        </Route></Routes>
      </AuthContext.Provider>
    </MemoryRouter>);

    expect(screen.queryByText('Inventario protegido')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('El servicio de usuarios no está disponible. Intente más tarde');
  });
});
