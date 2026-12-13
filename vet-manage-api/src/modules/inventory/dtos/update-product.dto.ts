import { Allow, IsISO8601, IsOptional } from 'class-validator';
import { ProductFieldsDto } from './create-product.dto.js';

// El código es un identificador generado por el servidor y no forma parte del
// contrato de edición. El ValidationPipe rechaza cualquier `code` recibido.
export class UpdateProductDto extends ProductFieldsDto {
  @IsISO8601({ strict: true }, { message: 'La versión del producto debe ser una fecha ISO-8601 válida' })
  expectedUpdatedAt!: string;

  // El PATCH de producto puede guardar el stock mínimo junto con sus campos
  // generales en la misma transacción. El endpoint dedicado HU-03 se conserva.
  @Allow()
  @IsOptional()
  minimumStock?: unknown;
}
