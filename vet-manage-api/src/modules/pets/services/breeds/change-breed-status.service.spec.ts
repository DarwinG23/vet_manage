import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AUDIT_ACTIONS, AUDIT_MODULES } from '../../../audit/audit.catalog.js';
import { PERMISSIONS_METADATA } from '../../../identity/decorators/require-permissions.decorator.js';
import { BreedController } from '../../routes/breed.controller.js';
import { BREED_STATUS_MESSAGES, ChangeBreedStatusService } from './change-breed-status.service.js';

type Tx = {
  breed: {
    findUnique: ReturnType<typeof vi.fn>;
    updateMany: ReturnType<typeof vi.fn>;
  };
};

function build(tx: Tx) {
  const prisma = {
    $transaction: vi.fn(async (run: (transaction: Tx) => Promise<unknown>) => run(tx)),
  };
  const audit = { record: vi.fn(async () => undefined) };
  return { service: new ChangeBreedStatusService(prisma as never, audit as never), tx, audit };
}

function baseTx(overrides: Record<string, unknown> = {}): Tx {
  const isActive = (overrides.isActive as boolean | undefined) ?? true;
  return {
    breed: {
      findUnique: vi.fn()
        .mockResolvedValueOnce({
          id: 'breed-1',
          name: 'Labrador',
          isActive,
          updatedAt: new Date('2026-11-18T00:00:00.000Z'),
          species: { name: 'Canino' },
          ...overrides,
        })
        .mockResolvedValue({
          id: 'breed-1',
          isActive: !isActive,
          updatedAt: new Date('2026-11-26T00:00:00.000Z'),
        }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };
}

describe('ChangeBreedStatusService', () => {
  beforeEach(() => vi.clearAllMocks());

  it('inactiva una raza y registra la auditoría en la misma transacción', async () => {
    const tx = baseTx();
    const { service, audit } = build(tx);

    await expect(service.inactivate('breed-1', 'vet-1')).resolves.toEqual({
      message: BREED_STATUS_MESSAGES.inactivated,
      breed: {
        id: 'breed-1',
        isActive: false,
        updatedAt: new Date('2026-11-26T00:00:00.000Z'),
      },
    });
    expect(tx.breed.updateMany).toHaveBeenCalledWith({
      where: { id: 'breed-1', isActive: true },
      data: { isActive: false },
    });
    expect(audit.record).toHaveBeenCalledWith(tx, {
      actorId: 'vet-1',
      action: AUDIT_ACTIONS.inactivate,
      module: AUDIT_MODULES.breeds,
      affectedRecord: 'Labrador (Canino)',
      previousValue: { status: 'Activa' },
      newValue: { status: 'Inactiva' },
    });
  });

  it('activa una raza inactiva y registra la transición', async () => {
    const tx = baseTx({ isActive: false });
    const { service, audit } = build(tx);

    await expect(service.activate('breed-1', 'vet-1')).resolves.toMatchObject({
      message: BREED_STATUS_MESSAGES.activated,
      breed: { id: 'breed-1', isActive: true },
    });
    expect(tx.breed.updateMany).toHaveBeenCalledWith({
      where: { id: 'breed-1', isActive: false },
      data: { isActive: true },
    });
    expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({
      action: AUDIT_ACTIONS.activate,
      previousValue: { status: 'Inactiva' },
      newValue: { status: 'Activa' },
    }));
  });

  it.each([
    { isActive: false, action: 'inactivate' as const, message: BREED_STATUS_MESSAGES.alreadyInactive },
    { isActive: true, action: 'activate' as const, message: BREED_STATUS_MESSAGES.alreadyActive },
  ])(
    'rechaza repetir la transición cuando la raza ya está en el estado solicitado',
    async ({ isActive, action, message }) => {
      const tx = baseTx({ isActive });
      const { service, audit } = build(tx);

      await expect(service[action]('breed-1', 'vet-1')).rejects.toMatchObject({
        statusCode: 409,
        message,
      });
      expect(tx.breed.updateMany).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    },
  );

  it('una pareja concurrente de inactivaciones produce un éxito, un 409 y una sola auditoría', async () => {
    let isActive = true;
    const tx = baseTx();
    tx.breed.findUnique.mockReset().mockImplementation(async () => ({
      id: 'breed-1',
      name: 'Labrador',
      isActive,
      updatedAt: new Date('2026-11-18T00:00:00.000Z'),
      species: { name: 'Canino' },
    }));
    tx.breed.updateMany.mockImplementation(
      async (args: { where: { isActive: boolean }; data: { isActive: boolean } }) => {
        if (isActive !== args.where.isActive) return { count: 0 };
        isActive = args.data.isActive;
        return { count: 1 };
      },
    );
    const { service, audit } = build(tx);

    const results = await Promise.all([
      service.inactivate('breed-1', 'vet-1').then(() => null, (error: unknown) => error),
      service.inactivate('breed-1', 'vet-1').then(() => null, (error: unknown) => error),
    ]);

    expect(results.filter((result) => result === null)).toHaveLength(1);
    expect(results.find((result) => result !== null)).toMatchObject({ statusCode: 409 });
    expect(audit.record).toHaveBeenCalledTimes(1);
  });

  it('devuelve 404 si la raza no existe', async () => {
    const tx = baseTx();
    tx.breed.findUnique.mockReset().mockResolvedValue(null);
    const { service, audit } = build(tx);

    await expect(service.activate('missing-id', 'vet-1')).rejects.toMatchObject({
      statusCode: 404,
      message: BREED_STATUS_MESSAGES.notFound,
    });
    expect(tx.breed.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('exige breeds:change-status para activar e inactivar', () => {
    for (const method of ['activateBreed', 'inactivateBreed']) {
      const handler = Object.getOwnPropertyDescriptor(BreedController.prototype, method)?.value;
      expect(Reflect.getMetadata(PERMISSIONS_METADATA, handler)).toEqual(['breeds:change-status']);
    }
  });
});
