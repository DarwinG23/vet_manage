import { Allow } from 'class-validator';

// Los datos se validan juntos en validateClinicalUseInput para informar todos los campos pendientes (HU-07).
export class RegisterClinicalUseDto {
  @Allow()
  appointmentId?: unknown;

  @Allow()
  productId?: unknown;

  @Allow()
  quantity?: unknown;
}
