import { Injectable } from '@nestjs/common';
import { ApiException } from '../../../common/errors/api-exception.js';
import type { Procedure } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service.js';
import { AUDIT_ACTIONS, AUDIT_MODULES } from '../../audit/audit.catalog.js';
import { AuditService } from '../../audit/services/audit.service.js';
import { localNow } from '../../scheduling/common/local-time.js';
import { ProceduresRepository } from '../repositories/procedures.repository.js';

export const PROCEDURE_STATUS_MESSAGES = {
  notFound: 'Procedimiento no encontrado',
  inactivated: 'Procedimiento inactivado correctamente',
  activated: 'Procedimiento activado correctamente',
  inactiveType: 'No se puede activar el procedimiento porque su tipo está inactivo',
  hasFutureAppointments:
    'Existen citas programadas a futuro para este procedimiento. Cancélalas o reasígnalas antes de inactivarlo',
} as const;

const statusLabel = (isActive: boolean) => (isActive ? 'Activo' : 'Inactivo');

const SCHEDULED_APPOINTMENT_STATES = ['PROGRAMADA', 'CONFIRMADA'] as const;

export type ChangedProcedureStatus = { message: string; procedure: Procedure };

@Injectable()
export class ChangeProcedureStatusService {
  constructor(
    private readonly proceduresRepository: ProceduresRepository,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async execute(id: string, isActive: boolean, actorId: string): Promise<ChangedProcedureStatus> {
    const message = isActive ? PROCEDURE_STATUS_MESSAGES.activated : PROCEDURE_STATUS_MESSAGES.inactivated;

    const procedure = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.procedure.findUnique({
        where: { id },
        include: { procedureType: { select: { id: true, name: true, isActive: true } } },
      });
      if (!existing) throw ApiException.notFound(PROCEDURE_STATUS_MESSAGES.notFound);

      if (existing.isActive === isActive) return existing;
      if (isActive && !existing.procedureType.isActive) {
        throw ApiException.conflict(PROCEDURE_STATUS_MESSAGES.inactiveType);
      }

      // Un procedimiento se publica en la agenda como servicio; su estado y el
      // de las citas futuras deben validarse en la misma transacción.
      const canonicalName = `${existing.name} (${existing.procedureType.name})`.slice(0, 150);
      const linkedServices = await tx.servicio.findMany({
        where: {
          OR: [
            { procedureId: id },
            { nombre: canonicalName, procedureId: null },
          ],
        },
        select: { id: true, procedureId: true },
      });

      if (!isActive && linkedServices.length > 0) {
        const futureAppointment = await tx.cita.findFirst({
          where: {
            servicioId: { in: linkedServices.map(({ id: serviceId }) => serviceId) },
            estado: { in: [...SCHEDULED_APPOINTMENT_STATES] },
            fechaHora: { gt: localNow() },
          },
          select: { id: true },
        });
        if (futureAppointment) {
          throw ApiException.conflict(PROCEDURE_STATUS_MESSAGES.hasFutureAppointments);
        }
      }

      const claimed = await tx.procedure.updateMany({
        where: { id, isActive: existing.isActive },
        data: { isActive },
      });
      if (claimed.count === 0) {
        const current = await tx.procedure.findUnique({
          where: { id },
          include: {
            procedureType: { select: { id: true, name: true, isActive: true } },
            supplies: { include: { product: { select: { id: true, code: true, name: true } } } },
          },
        });
        if (!current) throw ApiException.notFound(PROCEDURE_STATUS_MESSAGES.notFound);
        return current;
      }

      const updated = await tx.procedure.findUniqueOrThrow({
        where: { id },
        include: {
          procedureType: { select: { id: true, name: true } },
          supplies: { include: { product: { select: { id: true, code: true, name: true } } } },
        },
      });
      const orphanIds = linkedServices
        .filter((service) => service.procedureId !== id)
        .map((service) => service.id);
      if (orphanIds.length > 0 && !linkedServices.some((service) => service.procedureId === id)) {
        await tx.servicio.updateMany({
          where: { id: { in: orphanIds } },
          data: { procedureId: id, estado: isActive },
        });
      }
      await tx.servicio.updateMany({
        where: orphanIds.length > 0
          ? { OR: [{ procedureId: id }, { id: { in: orphanIds } }] }
          : { procedureId: id },
        data: { estado: isActive },
      });
      await this.audit.record(tx, {
        actorId,
        action: isActive ? AUDIT_ACTIONS.activate : AUDIT_ACTIONS.inactivate,
        module: AUDIT_MODULES.procedures,
        affectedRecord: `${updated.name} (${updated.procedureType.name})`,
        previousValue: { status: statusLabel(existing.isActive) },
        newValue: { status: statusLabel(isActive) },
      });
      return updated;
    });

    return { message, procedure };
  }
}
