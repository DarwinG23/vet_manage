import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class ProcedureSupplyDto {
  @IsUUID('4', { message: 'El insumo seleccionado no es válido' })
  productId!: string;

  @Type(() => Number)
  @IsInt({ message: 'La cantidad de cada insumo debe ser un número entero' })
  @Min(1, { message: 'La cantidad de cada insumo debe ser mayor que cero' })
  quantity!: number;
}

export class RegisterProcedureDto {
  @IsUUID('4', { message: 'El tipo de procedimiento seleccionado no es válido' })
  procedureTypeId!: string;

  @IsString({ message: 'El nombre debe ser una cadena de texto' })
  @IsNotEmpty({ message: 'El nombre del procedimiento es obligatorio' })
  @MaxLength(150, { message: 'El nombre no puede exceder los 150 caracteres' })
  name!: string;

  @IsOptional()
  @IsString({ message: 'La descripción debe ser una cadena de texto' })
  @MaxLength(2000, { message: 'La descripción no puede exceder los 2000 caracteres' })
  @Matches(/^[^<>]*$/, { message: 'La descripción solo puede contener texto plano' })
  description?: string;

  @Transform(({ value }) => (value === null || value === '' ? value : Number(value)))
  @IsNotEmpty({ message: 'El precio base es obligatorio' })
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'El precio base debe tener hasta dos decimales' })
  @Min(0, { message: 'El precio base no puede ser negativo' })
  @Max(10000, { message: 'El precio base no puede exceder 10,000.00' })
  basePrice!: number;

  @IsOptional()
  @IsString({ message: 'Los requisitos previos deben ser texto' })
  prerequisites?: string;

  @IsOptional()
  @IsBoolean({ message: 'El indicador de hospitalización debe ser verdadero o falso' })
  requiresHospitalization?: boolean;

  @IsOptional()
  @IsArray({ message: 'Los insumos deben enviarse como una lista' })
  @ValidateNested({ each: true })
  @Type(() => ProcedureSupplyDto)
  supplies?: ProcedureSupplyDto[];
}
