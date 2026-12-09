import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ToastProvider } from './toast';
import { useToast } from './toast-context';

function ConfirmTrigger() {
  const { confirm } = useToast();

  return (
    <button
      type="button"
      onClick={() => void confirm('¿Inactivar la raza?', 'Sí, inactivar', 'danger', 'Cancelar')}
    >
      Abrir confirmación
    </button>
  );
}

describe('ToastProvider', () => {
  it('muestra la etiqueta de cancelación indicada en la confirmación', async () => {
    render(
      <ToastProvider>
        <ConfirmTrigger />
      </ToastProvider>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Abrir confirmación' }));

    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'No' })).not.toBeInTheDocument();
  });
});
