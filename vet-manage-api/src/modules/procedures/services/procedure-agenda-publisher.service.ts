import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service.js';

export type PublishableProcedure = {
  id: string;
  name: string;
  basePrice: Prisma.Decimal;
  requiresHospitalization: boolean;
  isActive: boolean;
  procedureType: { name: string };
};

type Branch = { id: string };

type LinkedService = {
  id: string;
  estado: boolean;
  tarifas: { sucursalId: string }[];
};

// Publica el catálogo clínico en la agenda: cada procedimiento queda
// representado por un servicio y una tarifa activa por sucursal.
@Injectable()
export class ProcedureAgendaPublisher {
  private syncInFlight: Promise<void> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  // Sincroniza procedimientos creados fuera del flujo de registro (datos de
  // prueba, importaciones o versiones anteriores) antes de ofrecer la agenda.
  ensureAll(): Promise<void> {
    if (!this.syncInFlight) {
      this.syncInFlight = this.syncAll().finally(() => {
        this.syncInFlight = null;
      });
    }
    return this.syncInFlight;
  }

  async publish(tx: Prisma.TransactionClient, procedure: PublishableProcedure): Promise<void> {
    const branches = await tx.sucursal.findMany({
      where: { estado: true },
      select: { id: true },
    });
    await this.ensureService(tx, procedure, null, branches);
  }

  private async syncAll(): Promise<void> {
    const branches = await this.prisma.sucursal.findMany({
      where: { estado: true },
      select: { id: true },
    });
    const procedures = await this.prisma.procedure.findMany({
      select: {
        id: true,
        name: true,
        basePrice: true,
        requiresHospitalization: true,
        isActive: true,
        procedureType: { select: { name: true } },
        servicio: {
          select: {
            id: true,
            estado: true,
            tarifas: {
              where: { estado: true },
              select: { sucursalId: true },
            },
          },
        },
      },
    });

    const pending = procedures.filter((procedure) => this.needsSync(procedure, branches));
    if (pending.length === 0) return;

    await this.prisma.$transaction(async (tx) => {
      for (const procedure of pending) {
        await this.ensureService(tx, procedure, procedure.servicio, branches);
      }
    });
  }

  private needsSync(
    procedure: PublishableProcedure & { servicio: LinkedService | null },
    branches: Branch[],
  ): boolean {
    if (!procedure.servicio) return true;
    if (procedure.servicio.estado !== procedure.isActive) return true;
    const coveredBranches = new Set(procedure.servicio.tarifas.map(({ sucursalId }) => sucursalId));
    return branches.some((branch) => !coveredBranches.has(branch.id));
  }

  private async ensureService(
    tx: Prisma.TransactionClient,
    procedure: PublishableProcedure,
    existing: LinkedService | null,
    branches: Branch[],
  ): Promise<void> {
    let service = existing ?? (await this.findOrCreateService(tx, procedure));

    if (service.estado !== procedure.isActive) {
      await tx.servicio.update({
        where: { id: service.id },
        data: { estado: procedure.isActive },
      });
      service = { ...service, estado: procedure.isActive };
    }

    const coveredBranches = new Set(service.tarifas.map(({ sucursalId }) => sucursalId));
    const missingBranches = branches.filter((branch) => !coveredBranches.has(branch.id));
    if (missingBranches.length === 0) return;

    await tx.tarifa.createMany({
      data: missingBranches.map((branch) => ({
        servicioId: service.id,
        sucursalId: branch.id,
        importe: procedure.basePrice,
        estado: true,
      })),
    });
  }

  private async findOrCreateService(tx: Prisma.TransactionClient, procedure: PublishableProcedure) {
    const canonical = this.serviceName(procedure.name, procedure.procedureType.name, 1);
    const orphan = await tx.servicio.findFirst({
      where: { nombre: canonical, procedureId: null },
      select: {
        id: true,
        estado: true,
        tarifas: { where: { estado: true }, select: { sucursalId: true } },
      },
    });
    if (orphan) {
      return tx.servicio.update({
        where: { id: orphan.id },
        data: {
          procedureId: procedure.id,
          duracionMaximaMin: procedure.requiresHospitalization ? 120 : 60,
        },
        select: {
          id: true,
          estado: true,
          tarifas: { where: { estado: true }, select: { sucursalId: true } },
        },
      });
    }

    const nombre = await this.uniqueServiceName(tx, procedure.name, procedure.procedureType.name);
    return tx.servicio.upsert({
      where: { procedureId: procedure.id },
      create: {
        nombre,
        duracionMaximaMin: procedure.requiresHospitalization ? 120 : 60,
        estado: procedure.isActive,
        procedureId: procedure.id,
      },
      update: {},
      select: {
        id: true,
        estado: true,
        tarifas: { where: { estado: true }, select: { sucursalId: true } },
      },
    });
  }

  private baseName(name: string, typeName: string) {
    return `${name} (${typeName})`;
  }

  // Nombre único con el mismo formato que el registro y sufijo cuando choca.
  serviceName(name: string, typeName: string, suffix: number) {
    const base = this.baseName(name, typeName);
    if (suffix <= 1) return base.slice(0, 150);
    const tail = ` #${suffix}`;
    return `${base.slice(0, 150 - tail.length)}${tail}`;
  }

  async uniqueServiceName(tx: Prisma.TransactionClient, name: string, typeName: string) {
    let suffix = 1;
    let candidate = this.serviceName(name, typeName, suffix);
    while (await tx.servicio.findUnique({ where: { nombre: candidate }, select: { id: true } })) {
      suffix += 1;
      candidate = this.serviceName(name, typeName, suffix);
    }
    return candidate;
  }
}
