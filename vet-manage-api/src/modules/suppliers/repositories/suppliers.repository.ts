import { Injectable } from '@nestjs/common';
import { ApiException } from '../../../common/errors/api-exception.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service.js';
import type { SupplierListStatus } from '../dtos/list-suppliers-query.dto.js';

export type SupplierRecord = {
  id: string;
  businessName: string;
  ruc: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type ListSuppliersInput = {
  page: number;
  pageSize: number;
  search?: string;
  status?: SupplierListStatus;
};

@Injectable()
export class SuppliersRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: { businessName: string; ruc: string }): Promise<SupplierRecord> {
    return this.prisma.supplier.create({
      data: { ...data, isActive: true },
      select: this.supplierSelection,
    });
  }

  async findSuppliers(query: ListSuppliersInput): Promise<{ suppliers: SupplierRecord[]; total: number }> {
    const search = query.search?.trim();
    const where = {
      ...(query.status ? { isActive: query.status === 'ACTIVE' } : {}),
      ...(search
        ? {
            OR: [
              { businessName: { contains: search, mode: 'insensitive' as const } },
              { ruc: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    } satisfies Prisma.SupplierWhereInput;

    const [suppliers, total] = await this.prisma.$transaction([
      this.prisma.supplier.findMany({
        where,
        select: this.supplierSelection,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.supplier.count({ where }),
    ]);

    return { suppliers, total };
  }

  findById(id: string): Promise<SupplierRecord | null> {
    return this.prisma.supplier.findUnique({ where: { id }, select: this.supplierSelection });
  }

  findByRuc(ruc: string): Promise<{ id: string } | null> {
    return this.prisma.supplier.findUnique({ where: { ruc }, select: { id: true } });
  }

  update(id: string, data: Prisma.SupplierUpdateInput): Promise<SupplierRecord> {
    return this.prisma.supplier.update({ where: { id }, data, select: this.supplierSelection });
  }

  async deactivate(
    id: string,
    hasPendingOrders: (tx: Prisma.TransactionClient) => Promise<boolean>,
  ): Promise<SupplierRecord> {
    return this.prisma.$transaction(async (tx) => {
      // This row lock is shared with purchase-order creation. At READ COMMITTED,
      // the following count sees any order committed by a creator that held the
      // same supplier lock first.
      const [supplier] = await tx.$queryRaw<Array<{ id: string; isActive: boolean }>>(
        Prisma.sql`SELECT "id", "is_active" AS "isActive"
          FROM "suppliers"
          WHERE "id" = ${id}::uuid
          FOR NO KEY UPDATE`,
      );
      if (!supplier) throw ApiException.notFound('Proveedor no encontrado');
      if (!supplier.isActive) {
        throw new ApiException('El proveedor ya está inactivo', 409, [], 'SUPPLIER_ALREADY_INACTIVE');
      }
      if (await hasPendingOrders(tx)) {
        throw new ApiException(
          'No se puede desactivar el proveedor porque tiene órdenes pendientes o parcialmente recibidas.',
          409,
          [],
          'SUPPLIER_HAS_PENDING_ORDERS',
        );
      }

      return tx.supplier.update({
        where: { id },
        data: { isActive: false },
        select: this.supplierSelection,
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  async activate(id: string): Promise<SupplierRecord> {
    return this.prisma.$transaction(async (tx) => {
      // Serialize status changes for this supplier; a concurrent activation
      // re-reads the committed active state after acquiring the same row lock.
      const [supplier] = await tx.$queryRaw<Array<{ id: string; isActive: boolean }>>(
        Prisma.sql`SELECT "id", "is_active" AS "isActive"
          FROM "suppliers"
          WHERE "id" = ${id}::uuid
          FOR NO KEY UPDATE`,
      );
      if (!supplier) throw ApiException.notFound('Proveedor no encontrado');
      if (supplier.isActive) {
        throw new ApiException('El proveedor ya está activo', 409, [], 'SUPPLIER_ALREADY_ACTIVE');
      }

      return tx.supplier.update({
        where: { id },
        data: { isActive: true },
        select: this.supplierSelection,
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  private get supplierSelection() {
    return {
      id: true,
      businessName: true,
      ruc: true,
      isActive: true,
      createdAt: true,
      updatedAt: true,
    } as const;
  }
}
