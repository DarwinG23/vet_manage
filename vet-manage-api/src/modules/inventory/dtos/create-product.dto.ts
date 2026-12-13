import { Type } from 'class-transformer';
import {
  Allow,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { CatalogReferenceDto } from './catalog-reference.dto.js';

export class ProductFieldsDto {
  @IsString()
  @IsNotEmpty({ message: 'El nombre del producto es obligatorio' })
  @MaxLength(150, { message: 'El nombre del producto no puede superar los 150 caracteres' })
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000, { message: 'La descripción no puede superar los 2000 caracteres' })
  description?: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'El precio unitario debe ser un número con hasta dos decimales' })
  unitPrice!: number;

  @ValidateNested()
  @Type(() => CatalogReferenceDto)
  category!: CatalogReferenceDto;

  @ValidateNested()
  @Type(() => CatalogReferenceDto)
  brand!: CatalogReferenceDto;
}

export class CreateProductDto extends ProductFieldsDto {
  // HU-03: la configuración inicial es opcional y comparte las reglas del
  // endpoint dedicado de stock mínimo.
  @Allow()
  @IsOptional()
  minimumStock?: unknown;
}
