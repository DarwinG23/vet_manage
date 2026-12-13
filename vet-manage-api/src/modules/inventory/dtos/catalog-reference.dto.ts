import { IsUUID } from 'class-validator';

export class CatalogReferenceDto {
  @IsUUID()
  id!: string;
}
