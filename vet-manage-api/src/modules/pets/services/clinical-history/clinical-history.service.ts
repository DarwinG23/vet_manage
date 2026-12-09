import { Injectable } from '@nestjs/common';
import { ApiException } from '../../../../common/errors/api-exception.js';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service.js';
import { AUDIT_ACTIONS, AUDIT_MODULES } from '../../../audit/audit.catalog.js';
import { AuditService } from '../../../audit/services/audit.service.js';
import type { CorrectClinicalHistoryDto } from '../../dtos/clinical-history/correct-clinical-history.dto.js';
import type { RegisterClinicalHistoryDto } from '../../dtos/clinical-history/register-clinical-history.dto.js';
import { PatientRepository } from '../../repositories/patient.repository.js';

const isUniqueViolation = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';

export const CLINICAL_HISTORY_MESSAGES = {
  registered: 'Historia clínica registrada exitosamente',
  corrected: 'Corrección de antecedentes registrada exitosamente',
  missing: 'Por favor, complete todos los campos obligatorios',
  invalidLength: 'El campo debe tener entre 10 y 150 caracteres',
  invalidText: 'El antecedente debe contener al menos 10 - 150 caracteres y texto descriptivo válido',
  notDescriptive: 'El antecedente debe contener al menos 10 caracteres y texto descriptivo válido',
  correctionMissingHistory: 'El paciente no cuenta con antecedentes registrados para corregir',
  patientNotFound: 'El paciente no existe',
  patientNotActive: 'Solo se puede registrar historia clínica para pacientes activos',
  alreadyExists: 'El paciente ya cuenta con una historia clínica registrada',
  notFound: 'No existe historia clínica registrada para este paciente',
} as const;

const MIN = 10;
const MAX = 150;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// HU-29: símbolos prohibidos en antecedentes/corrección: ( " ' # - ) y etiquetas HTML/JS.
const FORBIDDEN_SYMBOLS = /["'()#\-<>`]/;
const LETTERS = /\p{L}/u;

const isBlank = (value: unknown) =>
  value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : String(value));

const hasForbiddenSymbols = (value: string) => FORBIDDEN_SYMBOLS.test(value);
const isDescriptive = (value: string) => LETTERS.test(value);

const fail = (message: string, status: number, fields: string[], code: string) =>
  new ApiException(message, status, fields, code);

type UserNameRecord = {
  person: { firstName: string; lastName: string } | null;
} | null;

const formatUserName = (user: UserNameRecord, fallbackId: string) => {
  const first = user?.person?.firstName?.trim();
  const last = user?.person?.lastName?.trim();
  const full = [first, last].filter(Boolean).join(' ').trim();
  return full || fallbackId;
};

export type ClinicalHistoryCorrectionResponse = {
  id: string;
  clinicalHistoryId: string;
  reason: string;
  antecedents: string;
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
};

export type ClinicalHistoryResponse = {
  id: string;
  historyNumber: string;
  patientId: string;
  antecedents: string;
  currentStatus: string;
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  corrections: ClinicalHistoryCorrectionResponse[];
};

export type ClinicalHistoryView = {
  clinicalHistory: ClinicalHistoryResponse | null;
  canRegister: boolean;
  canCorrect: boolean;
};

type ClinicalHistoryCorrectionRecord = {
  id: string;
  clinicalHistoryId: string;
  reason: string;
  antecedents: string;
  createdByUserId: string;
  createdAt: Date;
  createdBy?: UserNameRecord;
};

type ClinicalHistoryRecord = {
  id: string;
  historyNumber: string;
  patientId: string;
  antecedents: string;
  currentStatus: string;
  createdByUserId: string;
  createdAt: Date;
  updatedAt: Date;
  createdBy?: UserNameRecord;
  corrections?: ClinicalHistoryCorrectionRecord[];
};

const HISTORY_INCLUDE = {
  createdBy: { select: { person: { select: { firstName: true, lastName: true } } } },
  corrections: {
    orderBy: { createdAt: 'asc' as const },
    include: { createdBy: { select: { person: { select: { firstName: true, lastName: true } } } } },
  },
} as const;

@Injectable()
export class ClinicalHistoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly patients: PatientRepository,
    private readonly audit: AuditService,
  ) {}

  async getByPatientId(patientId: string): Promise<ClinicalHistoryView> {
    const patient = await this.getPatientOrThrow(patientId);
    const history = await this.prisma.clinicalHistory.findUnique({
      where: { patientId },
      include: HISTORY_INCLUDE,
    });
    return {
      clinicalHistory: history ? this.toResponse(history) : null,
      canRegister: patient.status === 'ACTIVE' && !history,
      canCorrect: patient.status === 'ACTIVE' && Boolean(history),
    };
  }

  async register(patientId: string, dto: RegisterClinicalHistoryDto, actorId: string): Promise<ClinicalHistoryResponse> {
    const data = this.validate(dto);
    const patient = await this.getPatientOrThrow(patientId);

    if (patient.status === 'DEACTIVATED') {
      throw fail('No se puede registrar historia clínica para un paciente dado de baja', 409, ['patientId'], 'CLINICAL_HISTORY_PATIENT_DEACTIVATED');
    }
    if (patient.status !== 'ACTIVE') {
      throw fail(CLINICAL_HISTORY_MESSAGES.patientNotActive, 409, ['patientId'], 'CLINICAL_HISTORY_PATIENT_NOT_ACTIVE');
    }

    const existing = await this.prisma.clinicalHistory.findUnique({ where: { patientId }, select: { id: true } });
    if (existing) {
      throw fail(CLINICAL_HISTORY_MESSAGES.alreadyExists, 409, ['patientId'], 'CLINICAL_HISTORY_ALREADY_EXISTS');
    }

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const history = await tx.clinicalHistory.create({
          data: {
            patientId,
            antecedents: data.antecedents,
            currentStatus: data.currentStatus,
            createdByUserId: actorId,
          },
          include: HISTORY_INCLUDE,
        });
        await this.audit.record(tx, {
          actorId,
          action: AUDIT_ACTIONS.register,
          module: AUDIT_MODULES.clinicalHistory,
          affectedRecord: `${patient.name} (${history.historyNumber})`,
        });
        return history;
      });

      return this.toResponse(created);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw fail(CLINICAL_HISTORY_MESSAGES.alreadyExists, 409, ['patientId'], 'CLINICAL_HISTORY_ALREADY_EXISTS');
      }
      throw error;
    }
  }

  async correct(patientId: string, dto: CorrectClinicalHistoryDto, actorId: string): Promise<ClinicalHistoryResponse> {
    const data = this.validateCorrection(dto);
    const patient = await this.getPatientOrThrow(patientId);
    if (patient.status === 'DEACTIVATED') {
      throw fail('No se puede registrar historia clínica para un paciente dado de baja', 409, ['patientId'], 'CLINICAL_HISTORY_PATIENT_DEACTIVATED');
    }
    if (patient.status !== 'ACTIVE') {
      throw fail(CLINICAL_HISTORY_MESSAGES.patientNotActive, 409, ['patientId'], 'CLINICAL_HISTORY_PATIENT_NOT_ACTIVE');
    }

    const history = await this.prisma.clinicalHistory.findUnique({ where: { patientId }, select: { id: true } });
    if (!history) {
      throw fail(CLINICAL_HISTORY_MESSAGES.correctionMissingHistory, 409, ['patientId'], 'CLINICAL_HISTORY_MISSING_FOR_CORRECTION');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.clinicalHistoryCorrection.create({
        data: {
          clinicalHistoryId: history.id,
          reason: data.reason,
          antecedents: data.antecedents,
          createdByUserId: actorId,
        },
      });
      const full = await tx.clinicalHistory.findUnique({
        where: { id: history.id },
        include: HISTORY_INCLUDE,
      });
      await this.audit.record(tx, {
        actorId,
        action: AUDIT_ACTIONS.correct,
        module: AUDIT_MODULES.clinicalHistory,
        affectedRecord: `${patient.name} (${full?.historyNumber ?? history.id})`,
      });
      return full!;
    });

    return this.toResponse(updated);
  }

  private async getPatientOrThrow(patientId: string) {
    if (!UUID_PATTERN.test(patientId)) {
      throw fail(CLINICAL_HISTORY_MESSAGES.patientNotFound, 404, ['patientId'], 'CLINICAL_HISTORY_PATIENT_NOT_FOUND');
    }
    const patient = await this.patients.findById(patientId);
    if (!patient) {
      throw fail(CLINICAL_HISTORY_MESSAGES.patientNotFound, 404, ['patientId'], 'CLINICAL_HISTORY_PATIENT_NOT_FOUND');
    }
    return patient;
  }

  private validateCorrection(dto: CorrectClinicalHistoryDto): { reason: string; antecedents: string } {
    const missing = (['reason', 'antecedents'] as const).filter((field) => isBlank(dto[field]));
    if (missing.length > 0) throw fail(CLINICAL_HISTORY_MESSAGES.missing, 400, [...missing], 'CLINICAL_HISTORY_MISSING_FIELDS');

    const reason = text(dto.reason);
    const antecedents = text(dto.antecedents);
    const invalidLength = [
      ['reason', reason.length < MIN || reason.length > MAX],
      ['antecedents', antecedents.length < MIN || antecedents.length > MAX],
    ].filter(([, invalid]) => invalid).map(([field]) => field as string);
    if (invalidLength.length > 0) {
      throw fail(CLINICAL_HISTORY_MESSAGES.invalidLength, 400, invalidLength, 'CLINICAL_HISTORY_INVALID_LENGTH');
    }
    const invalidFormat = [
      ['reason', hasForbiddenSymbols(reason)],
      ['antecedents', hasForbiddenSymbols(antecedents)],
    ].filter(([, invalid]) => invalid).map(([field]) => field as string);
    if (invalidFormat.length > 0) {
      throw fail(CLINICAL_HISTORY_MESSAGES.invalidText, 400, invalidFormat, 'CLINICAL_HISTORY_INVALID_FORMAT');
    }
    const notDescriptive = [
      ['reason', !isDescriptive(reason)],
      ['antecedents', !isDescriptive(antecedents)],
    ].filter(([, invalid]) => invalid).map(([field]) => field as string);
    if (notDescriptive.length > 0) {
      throw fail(CLINICAL_HISTORY_MESSAGES.notDescriptive, 400, notDescriptive, 'CLINICAL_HISTORY_NOT_DESCRIPTIVE');
    }
    return { reason, antecedents };
  }

  private validate(dto: RegisterClinicalHistoryDto): { antecedents: string; currentStatus: string } {
    const missing = (['antecedents', 'currentStatus'] as const).filter((field) => isBlank(dto[field]));
    if (missing.length > 0) throw fail(CLINICAL_HISTORY_MESSAGES.missing, 400, [...missing], 'CLINICAL_HISTORY_MISSING_FIELDS');

    const antecedents = text(dto.antecedents);
    const currentStatus = text(dto.currentStatus);
    const invalidLength = [
      ['antecedents', antecedents.length < MIN || antecedents.length > MAX],
      ['currentStatus', currentStatus.length < MIN || currentStatus.length > MAX],
    ].filter(([, invalid]) => invalid).map(([field]) => field as string);
    if (invalidLength.length > 0) {
      throw fail(CLINICAL_HISTORY_MESSAGES.invalidLength, 400, invalidLength, 'CLINICAL_HISTORY_INVALID_LENGTH');
    }
    const invalidFormat = [
      ['antecedents', hasForbiddenSymbols(antecedents)],
      ['currentStatus', hasForbiddenSymbols(currentStatus)],
    ].filter(([, invalid]) => invalid).map(([field]) => field as string);
    if (invalidFormat.length > 0) {
      throw fail(CLINICAL_HISTORY_MESSAGES.invalidText, 400, invalidFormat, 'CLINICAL_HISTORY_INVALID_FORMAT');
    }
    const notDescriptive = [
      ['antecedents', !isDescriptive(antecedents)],
      ['currentStatus', !isDescriptive(currentStatus)],
    ].filter(([, invalid]) => invalid).map(([field]) => field as string);
    if (notDescriptive.length > 0) {
      throw fail(CLINICAL_HISTORY_MESSAGES.notDescriptive, 400, notDescriptive, 'CLINICAL_HISTORY_NOT_DESCRIPTIVE');
    }

    return { antecedents, currentStatus };
  }

  private toResponse(history: ClinicalHistoryRecord): ClinicalHistoryResponse {
    return {
      id: history.id,
      historyNumber: history.historyNumber,
      patientId: history.patientId,
      antecedents: history.antecedents,
      currentStatus: history.currentStatus,
      createdByUserId: history.createdByUserId,
      createdByName: formatUserName(history.createdBy ?? null, history.createdByUserId),
      createdAt: history.createdAt.toISOString(),
      updatedAt: history.updatedAt.toISOString(),
      corrections: (history.corrections ?? []).map((correction) => ({
        id: correction.id,
        clinicalHistoryId: correction.clinicalHistoryId,
        reason: correction.reason,
        antecedents: correction.antecedents,
        createdByUserId: correction.createdByUserId,
        createdByName: formatUserName(correction.createdBy ?? null, correction.createdByUserId),
        createdAt: correction.createdAt.toISOString(),
      })),
    };
  }
}
