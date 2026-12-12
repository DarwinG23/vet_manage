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

  it('usa el título indicado y conserva el título por defecto cuando no se indica', async () => {
    function Titled() {
      const { confirm } = useToast();
      return (
        <>
          <button type="button" onClick={() => void confirm('Texto', 'Confirmar', 'success', 'No', 'Confirmar salida por uso clínico')}>Con título</button>
          <button type="button" onClick={() => void confirm('Texto', 'Confirmar', 'success')}>Sin título</button>
        </>
      );
    }
    render(<ToastProvider><Titled /></ToastProvider>);

    await userEvent.click(screen.getByRole('button', { name: 'Con título' }));
    expect(within(screen.getByRole('alertdialog')).getByRole('heading', { name: 'Confirmar salida por uso clínico' })).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'No' }));

    await userEvent.click(screen.getByRole('button', { name: 'Sin título' }));
    expect(within(screen.getByRole('alertdialog')).getByRole('heading', { name: 'Confirmar activación' })).toBeInTheDocument();
  });
});
