import { Injectable } from '@nestjs/common';
import type { Prisma, ProcedureType } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service.js';

const normalizeForComparison = (value: string): string =>
  value
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

@Injectable()
export class ProcedureTypesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByName(name: string): Promise<ProcedureType | null> {
    const normalizedTarget = normalizeForComparison(name);
    const all = await this.prisma.procedureType.findMany();
    return all.find((pt) => normalizeForComparison(pt.name) === normalizedTarget) ?? null;
  }

  findAll(): Promise<ProcedureType[]> {
    return this.prisma.procedureType.findMany({ orderBy: { name: 'asc' } });
  }

  findActive(): Promise<Pick<ProcedureType, 'id' | 'name'>[]> {
    return this.prisma.procedureType.findMany({
      where: { isActive: true },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
  }

  findById(id: string, tx?: Prisma.TransactionClient): Promise<ProcedureType | null> {
    return (tx ?? this.prisma).procedureType.findUnique({ where: { id } });
  }

  updateStatus(id: string, isActive: boolean, tx?: Prisma.TransactionClient): Promise<ProcedureType> {
    return (tx ?? this.prisma).procedureType.update({
      where: { id },
      data: { isActive },
    });
  }

  create(
    data: { name: string; description?: string | null },
    tx?: Prisma.TransactionClient,
  ): Promise<ProcedureType> {
    return (tx ?? this.prisma).procedureType.create({
      data: {
        name: data.name.trim(),
        description: data.description?.trim() || null,
        isActive: true,
      },
    });
  }
}
