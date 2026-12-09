import { Injectable } from '@nestjs/common';
import { ApiException } from '../../../../common/errors/api-exception.js';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service.js';
import { localNow } from '../../../scheduling/common/local-time.js';
import { AUDIT_ACTIONS, AUDIT_MODULES } from '../../../audit/audit.catalog.js';
import { AuditService } from '../../../audit/services/audit.service.js';

export const PATIENT_DEACTIVATION_MESSAGES = {
  notFound: 'Paciente no encontrado',
  reasonRequired: 'Ingrese el motivo de la baja',
  reasonTooLong: 'El motivo no puede superar 500 caracteres',
  alreadyDeactivated: 'El paciente ya se encuentra dado de baja',
  hasFutureAppointments: 'El paciente tiene citas programadas, confirmadas o en curso. Cancele o reprograme las citas antes de darlo de baja.',
  deactivatedOk: 'Paciente dado de baja exitosamente',
} as const;

export const PATIENT_DEACTIVATION_REASON_MAX = 500;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type DeactivatedPatientResult = {
  message: string;
  patient: {
    id: string;
    status: 'DEACTIVATED';
    deactivatedAt: string;
    deactivationReason: string;
    deactivatedBy: string | null;
  };
};

@Injectable()
export class DeactivatePatientService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async execute(patientId: string, reason: string | undefined, actorId: string): Promise<DeactivatedPatientResult> {
    if (!UUID_PATTERN.test(patientId)) throw ApiException.notFound(PATIENT_DEACTIVATION_MESSAGES.notFound);

    const trimmed = (reason ?? '').trim();
    if (!trimmed) {
      throw new ApiException(PATIENT_DEACTIVATION_MESSAGES.reasonRequired, 400, ['reason'], 'PATIENT_DEACTIVATION_REASON_REQUIRED');
    }
    if (trimmed.length > PATIENT_DEACTIVATION_REASON_MAX) {
      throw new ApiException(PATIENT_DEACTIVATION_MESSAGES.reasonTooLong, 400, ['reason'], 'PATIENT_DEACTIVATION_REASON_TOO_LONG');
    }

    const deactivatedAt = new Date();
    const now = localNow();

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM patients WHERE id = ${patientId}::uuid FOR UPDATE`;
      const patient = await tx.patient.findUnique({
        where: { id: patientId },
        select: { id: true, name: true, code: true, status: true },
      });

      if (!patient) throw ApiException.notFound(PATIENT_DEACTIVATION_MESSAGES.notFound);
      if (patient.status === 'DEACTIVATED') {
        throw new ApiException(PATIENT_DEACTIVATION_MESSAGES.alreadyDeactivated, 409, [], 'PATIENT_ALREADY_DEACTIVATED');
      }

      const futureAppointments = await tx.cita.count({
        where: {
          pacienteId: patientId,
          OR: [
            { estado: { in: ['PROGRAMADA', 'CONFIRMADA'] }, fechaHora: { gte: now } },
            { estado: 'EN_CURSO' },
          ],
        },
      });
      if (futureAppointments > 0) {
        throw new ApiException(
          PATIENT_DEACTIVATION_MESSAGES.hasFutureAppointments,
          409,
          [],
          'PATIENT_HAS_FUTURE_APPOINTMENTS',
        );
      }

      await tx.patient.update({
        where: { id: patientId },
        data: {
          status: 'DEACTIVATED',
          deactivatedAt,
          deactivatedById: actorId,
          deactivationReason: trimmed,
        },
      });

      await this.audit.record(tx, {
        actorId,
        action: AUDIT_ACTIONS.deactivate,
        module: AUDIT_MODULES.patients,
        affectedRecord: `${patient.name} (${patient.code})`,
        previousValue: { status: this.statusLabel(patient.status) },
        newValue: { status: 'De baja', reason: trimmed },
      });

      const actor = await tx.user.findUnique({
        where: { id: actorId },
        select: { person: { select: { firstName: true, lastName: true } } },
      });
      const deactivatedBy = actor?.person ? `${actor.person.firstName} ${actor.person.lastName}` : null;

      return { deactivatedBy };
    });

    return {
      message: PATIENT_DEACTIVATION_MESSAGES.deactivatedOk,
      patient: {
        id: patientId,
        status: 'DEACTIVATED',
        deactivatedAt: deactivatedAt.toISOString(),
        deactivationReason: trimmed,
        deactivatedBy: result.deactivatedBy,
      },
    };
  }

  private statusLabel(status: 'ACTIVE' | 'INACTIVE' | 'DEACTIVATED'): string {
    if (status === 'ACTIVE') return 'Activo';
    if (status === 'INACTIVE') return 'Inactivo';
    return 'De baja';
  }
}
