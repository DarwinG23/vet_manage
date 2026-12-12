import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { BrandSearchSelect } from './brand-search-select';

const brands = [
  { id: 'brand-1', name: 'Zoëtis' },
  { id: 'brand-2', name: 'Alimentos Muñeca Ñandú' },
  { id: 'brand-3', name: 'Royal Pet' },
];

describe('BrandSearchSelect', () => {
  it('filters partial names without case or accent sensitivity and selects by keyboard', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<BrandSearchSelect value="" options={brands} onChange={onChange} />);

    const input = screen.getByRole('combobox', { name: /Marca/ });
    await user.type(input, 'nAnDu');

    expect(screen.getAllByRole('option')).toHaveLength(1);
    expect(screen.getByRole('option', { name: 'Alimentos Muñeca Ñandú' })).toBeInTheDocument();
    expect(onChange).toHaveBeenLastCalledWith('');
    await user.keyboard('{ArrowDown}{Enter}');

    expect(onChange).toHaveBeenLastCalledWith('brand-2');
    expect(input).toHaveValue('Alimentos Muñeca Ñandú');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('selects a matching brand with the mouse and reports no matches clearly', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<BrandSearchSelect value="" options={brands} onChange={onChange} />);

    const input = screen.getByRole('combobox', { name: /Marca/ });
    await user.type(input, 'zoe');
    await user.click(screen.getByRole('option', { name: 'Zoëtis' }));
    expect(onChange).toHaveBeenLastCalledWith('brand-1');
    expect(input).toHaveValue('Zoëtis');

    await user.clear(input);
    await user.type(input, 'marca inexistente');
    expect(screen.getByRole('status')).toHaveTextContent('No se encontraron marcas');
    expect(onChange).toHaveBeenLastCalledWith('');
  });
});
