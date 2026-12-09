import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProcedureTypesRepository } from './procedure-types.repository.js';

describe('ProcedureTypesRepository', () => {
  const findFirst = vi.fn();
  const create = vi.fn();
  const findMany = vi.fn();
  const prisma = {
    procedureType: { findFirst, create, findMany },
  };
  let repository: ProcedureTypesRepository;

  beforeEach(() => {
    vi.resetAllMocks();
    repository = new ProcedureTypesRepository(prisma as never);
  });

  it('searches names without case or diacritic sensitivity after trimming', async () => {
    const existing = { id: 'pt-1', name: 'Cirugía', description: null, isActive: true };
    findMany.mockResolvedValue([existing]);

    await expect(repository.findByName(' cirugia ')).resolves.toEqual(existing);
    expect(findMany).toHaveBeenCalledTimes(1);
  });

  it('persists new types as active and stores blank descriptions as null', async () => {
    create.mockResolvedValue({ id: 'pt-1', name: 'Cirugía', description: null, isActive: true });

    await repository.create({ name: ' Cirugía ', description: '  ' });

    expect(create).toHaveBeenCalledWith({
      data: { name: 'Cirugía', description: null, isActive: true },
    });
  });

  it('trims non-empty descriptions before persistence', async () => {
    create.mockResolvedValue({ id: 'pt-1', name: 'Cirugía', description: 'Procedimientos quirúrgicos', isActive: true });

    await repository.create({ name: ' Cirugía ', description: ' Procedimientos quirúrgicos ' });

    expect(create).toHaveBeenCalledWith({
      data: { name: 'Cirugía', description: 'Procedimientos quirúrgicos', isActive: true },
    });
  });
});
