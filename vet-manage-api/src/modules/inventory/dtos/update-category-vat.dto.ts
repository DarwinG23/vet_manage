import { Validate, ValidatorConstraint, ValidatorConstraintInterface } from 'class-validator';
import type { ValidationArguments } from 'class-validator';
import { validateCategoryVatRate } from '../services/category-vat-input.service.js';

@ValidatorConstraint({ name: 'categoryVatRate', async: false })
class CategoryVatRateConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return validateCategoryVatRate(value) === null;
  }

  defaultMessage(validationArguments: ValidationArguments): string {
    return validateCategoryVatRate(validationArguments.value) ?? 'El IVA no es válido';
  }
}

export class UpdateCategoryVatDto {
  @Validate(CategoryVatRateConstraint)
  vatRate!: string;
}
