import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';

const movementTypes = ['ENTRADA', 'VENTA', 'DEVOLUCION_VENTA', 'USO_CLINICO', 'AJUSTE', 'BAJA'] as const;

export class ListInventoryMovementsQueryDto {
  @IsOptional()
  @IsUUID('all', { message: 'El identificador del lote no es válido' })
  batchId?: string;

  @IsOptional()
  @IsEnum(movementTypes, { message: 'El tipo de movimiento no es válido' })
  type?: typeof movementTypes[number];

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  page = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 20;
}
