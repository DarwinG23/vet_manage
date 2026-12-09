import { Injectable } from '@nestjs/common';
import { ApiException } from '../../../../common/errors/api-exception.js';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service.js';
import { AUDIT_ACTIONS, AUDIT_MODULES } from '../../../audit/audit.catalog.js';
import { AuditService } from '../../../audit/services/audit.service.js';
import { PatientRepository } from '../../repositories/patient.repository.js';

export const PATIENT_ACTIVATION_MESSAGES = {
  activated: 'Paciente activado exitosamente',
  notFound: 'Paciente no encontrado',
  deactivated: 'No se puede activar un paciente dado de baja',
  // DEF-S3-37: igual que HU-10 («El paciente ya está inactivo»).
  alreadyActive: 'El paciente ya está activo',
  // DEF-S3-35 y DEF-S3-36: el cliente debe estar activo para activar a su paciente.
  clientDeactivated: 'No se puede activar un paciente cuyo cliente está dado de baja',
  clientInactive: 'Active primero al cliente para poder activar a su paciente',
} as const;

export type ActivatedPatientResult = {
  message: string;
  patient: { id: string; status: 'ACTIVE' };
};

// Activa un paciente inactivo (HU-11). La fecha y el usuario de la activación quedan en la auditoría.
@Injectable()
export class ActivatePatientService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly patients: PatientRepository,
    private readonly audit: AuditService,
  ) {}

  async activate(patientId: string, actorId: string): Promise<ActivatedPatientResult> {
    await this.prisma.$transaction(async (tx) => {
      await this.patients.lockForUpdate(patientId, tx);
      // Mismos métodos del repositorio que la inactivación (HU-10).
      const patient = await this.patients.findForStatusChange(patientId, tx);
      if (!patient) throw new ApiException(PATIENT_ACTIVATION_MESSAGES.notFound, 404, [], 'PATIENT_NOT_FOUND');
      if (patient.status === 'DEACTIVATED') {
        throw new ApiException(PATIENT_ACTIVATION_MESSAGES.deactivated, 400, [], 'PATIENT_STATUS_DEACTIVATED');
      }
      if (patient.status === 'ACTIVE') {
        throw new ApiException(PATIENT_ACTIVATION_MESSAGES.alreadyActive, 409, [], 'PATIENT_ALREADY_ACTIVE');
      }
      if (patient.client.status === 'DEACTIVATED') {
        throw new ApiException(PATIENT_ACTIVATION_MESSAGES.clientDeactivated, 409, [], 'PATIENT_CLIENT_DEACTIVATED');
      }
      if (patient.client.status === 'INACTIVE') {
        throw new ApiException(PATIENT_ACTIVATION_MESSAGES.clientInactive, 409, [], 'PATIENT_CLIENT_INACTIVE');
      }

      await this.patients.updateStatus(patientId, 'ACTIVE', tx);
      await this.audit.record(tx, {
        actorId,
        action: AUDIT_ACTIONS.activate,
        module: AUDIT_MODULES.patients,
        affectedRecord: `${patient.name} (${patient.code})`,
        previousValue: { status: 'Inactivo' },
        newValue: { status: 'Activo' },
      });
    });

    return { message: PATIENT_ACTIVATION_MESSAGES.activated, patient: { id: patientId, status: 'ACTIVE' } };
  }
}
