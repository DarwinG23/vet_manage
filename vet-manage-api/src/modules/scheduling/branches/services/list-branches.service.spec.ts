import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProcedureAgendaPublisher } from '../../../procedures/services/procedure-agenda-publisher.service.js';
import type { BranchRepository } from '../repositories/branch.repository.js';
import { ListBranchesService } from './list-branches.service.js';

describe('ListBranchesService', () => {
  const findActiveBranchesWithRooms = vi.fn();
  const findActiveServices = vi.fn();
  const ensureAll = vi.fn();
  let service: ListBranchesService;

  beforeEach(() => {
    vi.resetAllMocks();
    findActiveBranchesWithRooms.mockResolvedValue([{ id: 'branch-1' }]);
    findActiveServices.mockResolvedValue([{ id: 'service-1', nombre: 'Consulta general' }]);
    ensureAll.mockResolvedValue(undefined);
    service = new ListBranchesService(
      { findActiveBranchesWithRooms, findActiveServices } as unknown as BranchRepository,
      { ensureAll } as unknown as ProcedureAgendaPublisher,
    );
  });

  it('lista sucursales sin tocar la sincronización de procedimientos', async () => {
    await expect(service.listBranches()).resolves.toEqual([{ id: 'branch-1' }]);
    expect(ensureAll).not.toHaveBeenCalled();
  });

  it('sincroniza el catálogo clínico antes de ofrecer los servicios de agenda', async () => {
    await expect(service.listServices()).resolves.toEqual([{ id: 'service-1', nombre: 'Consulta general' }]);

    expect(ensureAll).toHaveBeenCalledOnce();
    expect(findActiveServices).toHaveBeenCalledOnce();
    expect(ensureAll.mock.invocationCallOrder[0]).toBeLessThan(
      findActiveServices.mock.invocationCallOrder[0],
    );
  });
});
