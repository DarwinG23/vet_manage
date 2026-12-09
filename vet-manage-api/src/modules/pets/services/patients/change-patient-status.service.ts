import { Injectable } from '@nestjs/common';
import { ApiException } from '../../../../common/errors/api-exception.js';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service.js';
import { AUDIT_ACTIONS, AUDIT_MODULES } from '../../../audit/audit.catalog.js';
import { AuditService } from '../../../audit/services/audit.service.js';
import { PatientRepository } from '../../repositories/patient.repository.js';

export const PATIENT_STATUS_MESSAGES = {
  notFound: 'Paciente no encontrado',
  inactivated: 'Paciente inactivado exitosamente',
  alreadyInactive: 'El paciente ya está inactivo',
  deactivated: 'No se puede inactivar un paciente dado de baja',
  futureAppointments:
    'El paciente tiene citas programadas, confirmadas o en curso. Cancélelas o reprográmelas antes de inactivarlo.',
} as const;

const STATUS_LABELS = { ACTIVE: 'Activo', INACTIVE: 'Inactivo', DEACTIVATED: 'De baja' } as const;

export type InactivatedPatientResult = {
  message: string;
  patient: { id: string; status: 'INACTIVE' };
};

@Injectable()
export class ChangePatientStatusService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly patientRepository: PatientRepository,
    private readonly audit: AuditService,
  ) {}

  async inactivate(patientId: string, actorId: string): Promise<InactivatedPatientResult> {
    await this.prisma.$transaction(async (tx) => {
      await this.patientRepository.lockForUpdate(patientId, tx);
      const patient = await this.patientRepository.findForStatusChange(patientId, tx);
      if (!patient) throw ApiException.notFound(PATIENT_STATUS_MESSAGES.notFound);

      if (patient.status === 'INACTIVE') {
        throw new ApiException(PATIENT_STATUS_MESSAGES.alreadyInactive, 409, [], 'PATIENT_ALREADY_INACTIVE');
      }
      if (patient.status === 'DEACTIVATED') {
        throw new ApiException(PATIENT_STATUS_MESSAGES.deactivated, 409, [], 'PATIENT_DEACTIVATED');
      }

      const futureAppointments = await this.patientRepository.countFuturePendingAppointments(patientId, new Date(), tx);
      if (futureAppointments > 0) {
        throw new ApiException(PATIENT_STATUS_MESSAGES.futureAppointments, 409, [], 'PATIENT_FUTURE_APPOINTMENTS');
      }

      await this.patientRepository.updateStatus(patientId, 'INACTIVE', tx);
      await this.audit.record(tx, {
        actorId,
        action: AUDIT_ACTIONS.inactivate,
        module: AUDIT_MODULES.patients,
        affectedRecord: `${patient.name} (${patient.code})`,
        previousValue: { status: STATUS_LABELS.ACTIVE },
        newValue: { status: STATUS_LABELS.INACTIVE },
      });
    });

    return {
      message: PATIENT_STATUS_MESSAGES.inactivated,
      patient: { id: patientId, status: 'INACTIVE' },
    };
  }
}
