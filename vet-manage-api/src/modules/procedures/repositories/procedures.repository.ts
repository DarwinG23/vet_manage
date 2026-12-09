import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import type { Procedure, ProcedureType } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service.js';

const procedureInclude = {
  procedureType: { select: { id: true, name: true } },
  supplies: {
    include: {
      product: { select: { id: true, code: true, name: true } },
    },
  },
} as const;

const normalizeProcedureName = (value: string) =>
  value
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

@Injectable()
export class ProceduresRepository {
  constructor(private readonly prisma: PrismaService) {}

  findProcedureType(id: string): Promise<ProcedureType | null> {
    return this.prisma.procedureType.findUnique({ where: { id } });
  }

  async findByNameInType(procedureTypeId: string, name: string): Promise<Procedure | null> {
    const normalizedTarget = normalizeProcedureName(name);
    const procedures = await this.prisma.procedure.findMany({
      where: { procedureTypeId },
    });
    return procedures.find((p) => normalizeProcedureName(p.name) === normalizedTarget) ?? null;
  }

  async findActiveProducts(ids: string[]) {
    if (ids.length === 0) return [];
    return this.prisma.product.findMany({
      where: { id: { in: ids }, isActive: true },
      select: { id: true },
    });
  }

  findAll() {
    return this.prisma.procedure.findMany({
      include: procedureInclude,
      orderBy: [{ name: 'asc' }],
    });
  }

  updateStatus(id: string, isActive: boolean, tx: Prisma.TransactionClient) {
    return tx.procedure.update({
      where: { id },
      data: { isActive },
      include: procedureInclude,
    });
  }

  create(
    input: {
      procedureTypeId: string;
      name: string;
      description?: string;
      basePrice: number;
      prerequisites?: string;
      requiresHospitalization: boolean;
      supplies: { productId: string; quantity: number }[];
    },
    tx: Prisma.TransactionClient,
  ) {
    return tx.procedure.create({
      data: {
        procedureTypeId: input.procedureTypeId,
        name: input.name.trim(),
        description: input.description?.trim() || null,
        basePrice: new Prisma.Decimal(input.basePrice.toFixed(2)),
        prerequisites: input.prerequisites?.trim() || null,
        requiresHospitalization: input.requiresHospitalization,
        isActive: true,
        supplies: {
          create: input.supplies.map(({ productId, quantity }) => ({
            quantity,
            product: { connect: { id: productId } },
          })),
        },
      },
      include: procedureInclude,
    });
  }
}
