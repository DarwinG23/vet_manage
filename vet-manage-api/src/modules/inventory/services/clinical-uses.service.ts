import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { ApiException } from '../../../common/errors/api-exception.js';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service.js';
import type { RegisterClinicalUseDto } from '../dtos/register-clinical-use.dto.js';
import { validateClinicalUseInput } from './clinical-use-input.service.js';
import { isExpirationDateExpired } from './expiration-alerts.service.js';
import { lockProductsForStockChange, MinimumStockAlertsService } from '../../notifications/services/minimum-stock-alerts.service.js';

const personName = { select: { firstName: true, lastName: true } } as const;

const movementInclude = {
  batch: { select: { id: true, code: true, product: { select: { id: true, code: true, name: true } } } },
  user: { select: { id: true, person: personName } },
  appointment: { select: { id: true, numero: true, fechaHora: true, paciente: { select: { name: true } } } },
} as const;

type ClinicalUseMovement = Prisma.InventoryMovementGetPayload<{ include: typeof movementInclude }>;

// La consulta es una cita de tipo CONSULTA que no fue cancelada ni quedó como inasistencia.
const consultationWhere: Prisma.CitaWhereInput = {
  tipo: 'CONSULTA',
  estado: { notIn: ['CANCELADA', 'NO_ASISTIO'] },
};

@Injectable()
export class ClinicalUsesService {
  private readonly logger = new Logger(ClinicalUsesService.name);

  constructor(private readonly prisma: PrismaService) {}

  async listConsultations() {
    const consultations = await this.prisma.cita.findMany({
      where: consultationWhere,
      select: {
        id: true, numero: true, fechaHora: true,
        paciente: { select: { name: true } },
        veterinario: { select: { person: personName } },
      },
      orderBy: [{ fechaHora: 'desc' }, { numero: 'desc' }],
    });
    return consultations.map(({ id, numero, fechaHora, paciente, veterinario }) => ({
      id,
      number: numero,
      date: fechaHora.toISOString(),
      patientName: paciente.name,
      veterinarianName: `${veterinario.person.firstName} ${veterinario.person.lastName}`,
    }));
  }

  async register(input: RegisterClinicalUseDto, userId: string) {
    const validation = validateClinicalUseInput(input);
    if (!validation.valid) {
      const errors = Object.values(validation.errors);
      throw ApiException.badRequest(errors.length === 1 ? errors[0] : 'Revisa los datos de la salida', errors);
    }
    const { appointmentId, productId, quantity } = validation.value;

    try {
      return await this.prisma.$transaction(async (tx) => {
        const consultation = await tx.cita.findFirst({
          where: { id: appointmentId, ...consultationWhere },
          select: { id: true, numero: true },
        });
        if (!consultation) throw ApiException.notFound('La consulta seleccionada no existe o no está disponible');

        const product = await tx.product.findFirst({ where: { id: productId, isActive: true }, select: { id: true } });
        if (!product) throw ApiException.notFound('El producto seleccionado no existe');

        await lockProductsForStockChange(tx, [productId]);

        const batch = await this.takeFromBatch(tx, productId, quantity);

        const [updatedProduct] = await tx.product.updateManyAndReturn({
          where: { id: productId, stock: { gte: quantity }, isActive: true },
          data: { stock: { decrement: quantity } },
          select: { id: true, stock: true },
        });
        if (!updatedProduct) throw ApiException.conflict('Las existencias del producto no permiten registrar la salida');

        const movement = await tx.inventoryMovement.create({
          data: {
            batchId: batch.id,
            type: 'USO_CLINICO',
            quantity,
            stockBefore: batch.availableQuantity + quantity,
            stockAfter: batch.availableQuantity,
            reason: `Uso clínico en la consulta N.º ${consultation.numero}`,
            userId,
            appointmentId,
          },
          include: movementInclude,
        });
        await MinimumStockAlertsService.evaluate(tx, [productId]);
        return { product: updatedProduct, movement: this.toResponse(movement) };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    } catch (error) {
      if (error instanceof ApiException) throw error;
      this.logger.error('No se pudo registrar la salida por uso clínico', error);
      throw ApiException.internalServerError('No se pudo registrar la salida por uso clínico');
    }
  }

  // Descuenta de un único lote vigente: el que caduca primero y cubre toda la cantidad (misma regla que HU-08).
  private async takeFromBatch(tx: Prisma.TransactionClient, productId: string, quantity: number) {
    const usable = await this.findUsableBatches(tx, productId);
    for (const candidate of usable.filter(({ availableQuantity }) => availableQuantity >= quantity)) {
      // El UPDATE condicional evita descontar unidades que otra operación acaba de consumir.
      const [batch] = await tx.batch.updateManyAndReturn({
        where: { id: candidate.id, availableQuantity: { gte: quantity } },
        data: { availableQuantity: { decrement: quantity } },
        select: { id: true, availableQuantity: true },
      });
      if (batch) return batch;
    }

    const balances = (await this.findUsableBatches(tx, productId)).map(({ availableQuantity }) => availableQuantity);
    const stock = balances.reduce((total, balance) => total + balance, 0);
    const largest = Math.max(0, ...balances);
    throw ApiException.conflict(
      `Unidades de producto insuficiente. Cantidad actual en stock: ${stock}${largest < stock ? ` (máximo por lote: ${largest})` : ''}`,
    );
  }

  private async findUsableBatches(tx: Prisma.TransactionClient, productId: string) {
    const batches = await tx.batch.findMany({
      where: { productId, availableQuantity: { gt: 0 } },
      select: { id: true, availableQuantity: true, expirationDate: true },
      orderBy: [{ expirationDate: 'asc' }, { createdAt: 'asc' }, { code: 'asc' }],
    });
    return batches.filter(({ expirationDate }) => !isExpirationDateExpired(expirationDate));
  }

  private toResponse(movement: ClinicalUseMovement) {
    return {
      id: movement.id,
      type: movement.type,
      quantity: movement.quantity,
      reason: movement.reason ?? '',
      previousBalance: movement.stockBefore,
      resultingBalance: movement.stockAfter,
      occurredAt: movement.occurredAt.toISOString(),
      batch: movement.batch,
      user: { id: movement.user.id, ...movement.user.person },
      consultation: movement.appointment && {
        id: movement.appointment.id,
        number: movement.appointment.numero,
        date: movement.appointment.fechaHora.toISOString(),
        patientName: movement.appointment.paciente.name,
      },
    };
  }
}
