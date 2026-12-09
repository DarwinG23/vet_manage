import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service.js';
import type { Gender, Prisma, RecordStatus, ReproductiveStatus } from '../../../generated/prisma/client.js';
import { normalizeSearch } from '../services/patients/normalize-search.js';
import { patientSearchVariants } from '../services/patients/search-variants.js';

export type NewPatient = {
  name: string;
  gender: Gender;
  birthDate: Date;
  weightKg: number;
  heightCm: number;
  reproductiveStatus: ReproductiveStatus;
  color: string | null;
  clientId: string;
  speciesId: string;
  breedId: string;
};

export type PatientSearchQuery = {
  search?: string;
  page: number;
  pageSize: number;
};

export type PatientSearchRecord = {
  id: string;
  code: string;
  name: string;
  gender: Gender;
  birthDate: Date;
  weightKg: Prisma.Decimal;
  heightCm: Prisma.Decimal;
  reproductiveStatus: ReproductiveStatus;
  color: string | null;
  status: RecordStatus;
  deactivatedAt: Date | null;
  deactivationReason: string | null;
  deactivatedBy: { person: { firstName: string; lastName: string } } | null;
  createdAt: Date;
  client: {
    status: RecordStatus;
    person: { identification: string; firstName: string; lastName: string };
  };
  species: { id: string; name: string };
  breed: { id: string; name: string };
};

const patientWithCatalog = {
  species: { select: { id: true, name: true } },
  breed: { select: { id: true, name: true } },
} as const;

// Campos del paciente que devuelven la consulta (HU-12) y la actualización (HU-08).
const patientRecordSelect = {
  id: true,
  code: true,
  name: true,
  gender: true,
  birthDate: true,
  weightKg: true,
  heightCm: true,
  reproductiveStatus: true,
  color: true,
  status: true,
  deactivatedAt: true,
  deactivationReason: true,
  deactivatedBy: { select: { person: { select: { firstName: true, lastName: true } } } },
  createdAt: true,
  // El estado del cliente decide si el paciente se puede editar o activar (DEF-S3-23, 35, 36).
  client: {
    select: { status: true, person: { select: { identification: true, firstName: true, lastName: true } } },
  },
  species: { select: { id: true, name: true } },
  breed: { select: { id: true, name: true } },
} as const;

// Datos editables de un paciente (HU-08). El cliente y el código no forman parte de este tipo.
export type PatientChanges = Partial<Omit<NewPatient, 'clientId'>>;

const CODE_PATTERN = /^PAC-\d{4,6}$/i;
const CEDULA_PATTERN = /^\d{5,10}$/;

const patientSearchWhere = (search: string): Prisma.PatientWhereInput => {
  const term = search.trim();
  if (CODE_PATTERN.test(term)) {
    return { code: { equals: term.toUpperCase() } };
  }
  if (CEDULA_PATTERN.test(term)) {
    return { client: { person: { identification: { startsWith: term } } } };
  }

  const normalized = normalizeSearch(term);
  const variants = patientSearchVariants(term);
  const or: Prisma.PatientWhereInput[] = [];

  if (normalized.length >= 2) {
    or.push(...variants.map((variant) => ({
      name: { contains: variant, mode: 'insensitive' as const },
    })));
  }
  if (normalized.length >= 3) {
    or.push(...variants.map((variant) => ({
      client: { person: { firstName: { contains: variant, mode: 'insensitive' as const } } },
    })));
  }

  return { OR: or };
};

@Injectable()
export class PatientRepository {
  constructor(private readonly prisma: PrismaService) {}

  // El código (PAC-NNNNNN) y el estado ACTIVE los asigna la base de datos.
  create(data: NewPatient, tx?: Prisma.TransactionClient) {
    return (tx ?? this.prisma).patient.create({ data, include: patientWithCatalog });
  }

  // Bloquea la fila del paciente hasta terminar la transacción. Una segunda petición simultánea espera y
  // luego lee los datos ya cambiados, así no se duplican cambios ni auditorías (DEF-S3-29, DEF-S3-39).
  async lockForUpdate(id: string, tx: Prisma.TransactionClient): Promise<void> {
    await tx.$queryRaw`SELECT id FROM patients WHERE id = ${id}::uuid FOR UPDATE`;
  }

  // Paciente con sus ids de especie y raza, para validar y auditar la actualización.
  findForUpdate(id: string, tx: Prisma.TransactionClient) {
    return tx.patient.findUnique({
      where: { id },
      select: { ...patientRecordSelect, speciesId: true, breedId: true, species: { select: { id: true, name: true, isActive: true } }, breed: { select: { id: true, name: true, isActive: true, speciesId: true } } },
    });
  }

  update(id: string, data: PatientChanges, tx: Prisma.TransactionClient): Promise<PatientSearchRecord> {
    return tx.patient.update({ where: { id }, data, select: patientRecordSelect });
  }

  findById(id: string) {
    return this.prisma.patient.findUnique({
      where: { id },
      select: { id: true, name: true, status: true, clientId: true },
    });
  }

  findForStatusChange(id: string, tx?: Prisma.TransactionClient) {
    return (tx ?? this.prisma).patient.findUnique({
      where: { id },
      select: { id: true, code: true, name: true, status: true, client: { select: { status: true } } },
    });
  }

  countFuturePendingAppointments(patientId: string, now: Date, tx?: Prisma.TransactionClient) {
    return (tx ?? this.prisma).cita.count({
      where: {
        pacienteId: patientId,
        OR: [
          { estado: { in: ['PROGRAMADA', 'CONFIRMADA'] }, fechaHora: { gt: now } },
          { estado: 'EN_CURSO' },
        ],
      },
    });
  }

  updateStatus(id: string, status: RecordStatus, tx?: Prisma.TransactionClient) {
    return (tx ?? this.prisma).patient.update({
      where: { id },
      data: { status },
      select: { id: true, status: true },
    });
  }

  // Datos mínimos del paciente que necesitan otros módulos (HU-21 vacunaciones).
  findSummary(id: string) {
    return this.prisma.patient.findUnique({
      where: { id },
      select: { id: true, name: true, code: true, status: true, birthDate: true, weightKg: true, species: { select: { name: true } } },
    });
  }

  async searchPatients(query: PatientSearchQuery): Promise<{ patients: PatientSearchRecord[]; total: number }> {
    const search = query.search?.trim();
    const where: Prisma.PatientWhereInput = search ? patientSearchWhere(search) : {};

    const [patients, total] = await Promise.all([
      this.prisma.patient.findMany({
        where,
        select: {
          ...patientRecordSelect,
          deactivatedAt: true,
          deactivationReason: true,
          deactivatedBy: { select: { person: { select: { firstName: true, lastName: true } } } },
        },
        orderBy: [{ name: 'asc' }, { code: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.patient.count({ where }),
    ]);

    return { patients, total };
  }
}

export type CreatedPatient = Awaited<ReturnType<PatientRepository['create']>>;
