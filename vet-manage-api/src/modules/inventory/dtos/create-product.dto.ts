import { Type } from 'class-transformer';
import {
  IsISO8601,
  IsOptional,
  IsNotEmpty,
  IsNumber,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { CatalogReferenceDto } from './catalog-reference.dto.js';

export class CreateProductDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  code!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  description!: string;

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

export class UpdateProductDto extends CreateProductDto {
  @IsOptional()
  @IsISO8601({ strict: true })
  expectedUpdatedAt?: string;
}
