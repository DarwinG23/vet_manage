import { Injectable } from '@nestjs/common';
import type { Procedure } from '../../../generated/prisma/client.js';
import { ApiException } from '../../../common/errors/api-exception.js';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service.js';
import { AUDIT_ACTIONS, AUDIT_MODULES } from '../../audit/audit.catalog.js';
import { AuditService } from '../../audit/services/audit.service.js';
import { RegisterProcedureDto } from '../dtos/register-procedure.dto.js';
import { ProceduresRepository } from '../repositories/procedures.repository.js';
import { ProcedureAgendaPublisher } from './procedure-agenda-publisher.service.js';

const isUniqueViolation = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';

@Injectable()
export class RegisterProcedureService {
  constructor(
    private readonly proceduresRepository: ProceduresRepository,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly procedureAgenda: ProcedureAgendaPublisher,
  ) {}

  async execute(dto: RegisterProcedureDto, actorId: string): Promise<Procedure> {
    const name = dto.name?.trim();
    if (!name) throw ApiException.badRequest('El nombre del procedimiento es obligatorio');
    if (!Number.isFinite(dto.basePrice) || dto.basePrice < 0) {
      throw ApiException.badRequest('El precio base no puede ser negativo');
    }

    const procedureType = await this.proceduresRepository.findProcedureType(dto.procedureTypeId);
    if (!procedureType) throw ApiException.notFound('El tipo de procedimiento seleccionado no existe');
    if (!procedureType.isActive) throw ApiException.conflict('El tipo de procedimiento seleccionado está inactivo');

    const duplicateMessage = `Ya existe el procedimiento "${name}" para el tipo "${procedureType.name}"`;
    if (await this.proceduresRepository.findByNameInType(procedureType.id, name)) {
      throw ApiException.conflict(duplicateMessage);
    }

    const supplies = dto.supplies ?? [];
    if (new Set(supplies.map(({ productId }) => productId)).size !== supplies.length) {
      throw ApiException.badRequest('No se puede repetir un insumo en el procedimiento');
    }
    const activeProducts = await this.proceduresRepository.findActiveProducts(
      supplies.map(({ productId }) => productId),
    );
    if (activeProducts.length !== supplies.length) {
      throw ApiException.badRequest('Uno o más insumos no existen o están inactivos');
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const created = await this.proceduresRepository.create(
          {
            procedureTypeId: procedureType.id,
            name,
            description: dto.description,
            basePrice: dto.basePrice,
            prerequisites: dto.prerequisites,
            requiresHospitalization: dto.requiresHospitalization ?? false,
            supplies,
          },
          tx,
        );
        await this.procedureAgenda.publish(tx, created);
        await this.audit.record(tx, {
          actorId,
          action: AUDIT_ACTIONS.register,
          module: AUDIT_MODULES.procedures,
          affectedRecord: `${created.name} (${procedureType.name})`,
        });
        return created;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw ApiException.conflict(duplicateMessage);
      throw error;
    }
  }
}
