import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProceduresRepository } from '../repositories/procedures.repository.js';
import { RegisterProcedureService } from './register-procedure.service.js';

const actorId = 'user-1';
const type = { id: 'type-1', name: 'Cirugía', isActive: true };
const tx = { marker: 'tx' };

describe('RegisterProcedureService', () => {
  const findProcedureType = vi.fn();
  const findByNameInType = vi.fn();
  const findActiveProducts = vi.fn();
  const create = vi.fn();
  const publish = vi.fn(async () => undefined);
  const audit = { record: vi.fn(async () => undefined) };
  const prisma = { $transaction: vi.fn(async (run: (client: unknown) => unknown) => run(tx)) };
  let service: RegisterProcedureService;

  beforeEach(() => {
    vi.resetAllMocks();
    findProcedureType.mockResolvedValue(type);
    findByNameInType.mockResolvedValue(null);
    findActiveProducts.mockResolvedValue([{ id: 'product-1' }]);
    create.mockResolvedValue({
      id: 'procedure-1',
      name: 'Castración Felina',
      basePrice: 75,
      requiresHospitalization: false,
      procedureType: { id: type.id, name: type.name },
      supplies: [{ productId: 'product-1', quantity: 2 }],
    });
    service = new RegisterProcedureService(
      { findProcedureType, findByNameInType, findActiveProducts, create } as unknown as ProceduresRepository,
      prisma as never,
      audit as never,
      { publish } as never,
    );
  });

  it('creates a normalized procedure, links required supplies and audits it', async () => {
    const result = await service.execute({
      procedureTypeId: type.id,
      name: '  Castración Felina  ',
      basePrice: 75,
      prerequisites: '  Ayuno  ',
      supplies: [{ productId: 'product-1', quantity: 2 }],
    }, actorId);

    expect(findByNameInType).toHaveBeenCalledWith(type.id, 'Castración Felina');
    expect(findActiveProducts).toHaveBeenCalledWith(['product-1']);
    expect(create).toHaveBeenCalledWith({
      procedureTypeId: type.id,
      name: 'Castración Felina',
      description: undefined,
      basePrice: 75,
      prerequisites: '  Ayuno  ',
      requiresHospitalization: false,
      supplies: [{ productId: 'product-1', quantity: 2 }],
    }, tx);
    expect(result.id).toBe('procedure-1');
    expect(publish).toHaveBeenCalledWith(tx, expect.objectContaining({
      id: 'procedure-1',
      name: 'Castración Felina',
      procedureType: { id: type.id, name: type.name },
    }));
    expect(audit.record).toHaveBeenCalledWith(tx, {
      actorId,
      action: 'Registrar',
      module: 'Procedimientos',
      affectedRecord: 'Castración Felina (Cirugía)',
    });
  });

  it.each([-0.01, Number.NaN])('rejects invalid prices (%s)', async (basePrice) => {
    await expect(service.execute({
      procedureTypeId: type.id,
      name: 'Consulta',
      basePrice,
    }, actorId)).rejects.toMatchObject({ statusCode: 400 });
    expect(findProcedureType).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('rejects a name already registered for the selected type', async () => {
    findByNameInType.mockResolvedValue({ id: 'existing', name: 'Ecografía Abdominal' });

    await expect(service.execute({
      procedureTypeId: type.id,
      name: 'ecografía abdominal',
      basePrice: 0,
    }, actorId)).rejects.toMatchObject({ statusCode: 409 });
    expect(create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects inactive types and unavailable supplies', async () => {
    findProcedureType.mockResolvedValue({ ...type, isActive: false });
    await expect(service.execute({
      procedureTypeId: type.id,
      name: 'Consulta',
      basePrice: 0,
    }, actorId)).rejects.toMatchObject({ statusCode: 409 });

    findProcedureType.mockResolvedValue(type);
    findActiveProducts.mockResolvedValue([]);
    await expect(service.execute({
      procedureTypeId: type.id,
      name: 'Consulta',
      basePrice: 0,
      supplies: [{ productId: 'product-1', quantity: 1 }],
    }, actorId)).rejects.toMatchObject({ statusCode: 400 });
    expect(create).not.toHaveBeenCalled();
  });
});
