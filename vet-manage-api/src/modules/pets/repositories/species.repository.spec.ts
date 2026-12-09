import { describe, expect, it, vi } from 'vitest';
import { SpeciesRepository } from './species.repository.js';

describe('SpeciesRepository.updateStatusIfCurrent', () => {
  it('updates only when the current active flag matches and returns the species', async () => {
    const species = { id: 'sp-1', name: 'Canino', isActive: false };
    const tx = {
      species: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: vi.fn().mockResolvedValue(species),
      },
    };
    const repository = new SpeciesRepository({} as never);

    await expect(repository.updateStatusIfCurrent('sp-1', true, false, tx as never)).resolves.toBe(species);

    expect(tx.species.updateMany).toHaveBeenCalledWith({
      where: { id: 'sp-1', isActive: true },
      data: { isActive: false },
    });
    expect(tx.species.findUniqueOrThrow).toHaveBeenCalledWith({ where: { id: 'sp-1' } });
  });

  it('returns null and skips the reread when another request already changed the state', async () => {
    const tx = {
      species: {
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        findUniqueOrThrow: vi.fn(),
      },
    };
    const repository = new SpeciesRepository({} as never);

    await expect(repository.updateStatusIfCurrent('sp-1', true, false, tx as never)).resolves.toBeNull();

    expect(tx.species.findUniqueOrThrow).not.toHaveBeenCalled();
  });
});
