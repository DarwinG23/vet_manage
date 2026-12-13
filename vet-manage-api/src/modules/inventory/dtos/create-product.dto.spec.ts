import 'reflect-metadata';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { CreateProductDto } from './create-product.dto.js';
import { UpdateProductDto } from './update-product.dto.js';

const validProductFields = {
  name: 'Alimento para perro',
  unitPrice: '25.50',
  category: { id: '123e4567-e89b-42d3-a456-426614174000' },
  brand: { id: '123e4567-e89b-42d3-a456-426614174001' },
};
const validUpdateFields = { ...validProductFields, expectedUpdatedAt: '2026-11-19T00:00:00.000Z' };

const validationPipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });

describe('product DTOs (HU-01, HU-03, HU-09, DEF-009, DEF-010)', () => {
  it('allows creation without a client-supplied code and accepts minimum stock zero', () => {
    const dto = plainToInstance(CreateProductDto, { ...validProductFields, minimumStock: 0 });

    expect(validateSync(dto)).toEqual([]);
    expect(dto.minimumStock).toBe(0);
  });

  it('accepts an omitted optional description on create and edit', () => {
    expect(validateSync(plainToInstance(CreateProductDto, validProductFields))).toEqual([]);
    expect(validateSync(plainToInstance(UpdateProductDto, validUpdateFields))).toEqual([]);
  });

  it.each([
    ['creation', CreateProductDto],
    ['editing', UpdateProductDto],
  ] as const)('rejects a client-supplied product code on %s through the HTTP validation pipe', async (_operation, dtoType) => {
    await expect(validationPipe.transform(
      { ...(dtoType === UpdateProductDto ? validUpdateFields : validProductFields), code: 'CLIENT-CHOSEN-CODE' },
      { type: 'body', metatype: dtoType },
    )).rejects.toBeInstanceOf(BadRequestException);
  });

  it('allows product edits without code and accepts minimumStock in the combined update', () => {
    const dto = plainToInstance(UpdateProductDto, { ...validUpdateFields, minimumStock: 0 });

    expect(validateSync(dto)).toEqual([]);
    expect(dto).not.toHaveProperty('code');
  });

  it('requires a valid product version when editing', () => {
    const missingVersion = validateSync(plainToInstance(UpdateProductDto, validProductFields));
    const invalidVersion = validateSync(plainToInstance(UpdateProductDto, {
      ...validProductFields,
      expectedUpdatedAt: 'not-a-date',
    }));

    expect(missingVersion.map(({ property }) => property)).toContain('expectedUpdatedAt');
    expect(invalidVersion.map(({ property }) => property)).toContain('expectedUpdatedAt');
  });

  it('rejects catalog references without existing category and brand identifiers', async () => {
    await expect(validationPipe.transform({
      ...validProductFields,
      category: { name: 'Categoría no registrada' },
      brand: { name: 'Marca no registrada' },
    }, { type: 'body', metatype: CreateProductDto })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('enforces product name and description maximum lengths at the DTO boundary', () => {
    const errors = validateSync(plainToInstance(CreateProductDto, {
      ...validProductFields,
      name: 'n'.repeat(151),
      description: 'd'.repeat(2001),
    }));

    expect(errors.map(({ property }) => property)).toEqual(expect.arrayContaining(['name', 'description']));
  });
});
