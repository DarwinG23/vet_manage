import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { RegisterProcedureDto } from './register-procedure.dto.js';

describe('RegisterProcedureDto', () => {
  it('requires a valid type, name and base price', async () => {
    const errors = await validate(plainToInstance(RegisterProcedureDto, {}));
    const properties = errors.map((error) => error.property);

    expect(properties).toContain('procedureTypeId');
    expect(properties).toContain('name');
    expect(properties).toContain('basePrice');
  });

  it('rejects negative prices and accepts zero', async () => {
    const common = { procedureTypeId: '5d5fd221-e0c6-40ea-9631-37bf509f7781', name: 'Consulta' };
    const negativeErrors = await validate(plainToInstance(RegisterProcedureDto, { ...common, basePrice: -1 }));
    const zeroErrors = await validate(plainToInstance(RegisterProcedureDto, { ...common, basePrice: 0 }));

    expect(negativeErrors.find((error) => error.property === 'basePrice')).toBeDefined();
    expect(zeroErrors.find((error) => error.property === 'basePrice')).toBeUndefined();
  });

  it('requires positive integer quantities for supplies', async () => {
    const errors = await validate(plainToInstance(RegisterProcedureDto, {
      procedureTypeId: '5d5fd221-e0c6-40ea-9631-37bf509f7781',
      name: 'Consulta',
      basePrice: 0,
      supplies: [{ productId: 'bca0997f-d7be-4806-a305-6637af3dd113', quantity: 0 }],
    }));

    expect(errors.find((error) => error.property === 'supplies')?.children?.[0]?.children?.[0]?.property)
      .toBe('quantity');
  });

  it('rejects extreme base prices above 10000.00', async () => {
    const common = { procedureTypeId: '5d5fd221-e0c6-40ea-9631-37bf509f7781', name: 'Consulta' };
    const overLimitErrors = await validate(plainToInstance(RegisterProcedureDto, { ...common, basePrice: 10000.01 }));
    const extremeErrors = await validate(plainToInstance(RegisterProcedureDto, { ...common, basePrice: 999999.99 }));
    const maxValidErrors = await validate(plainToInstance(RegisterProcedureDto, { ...common, basePrice: 10000.00 }));

    expect(overLimitErrors.find((error) => error.property === 'basePrice')).toBeDefined();
    expect(extremeErrors.find((error) => error.property === 'basePrice')).toBeDefined();
    expect(maxValidErrors.find((error) => error.property === 'basePrice')).toBeUndefined();
  });

  it('rejects HTML or script tags in description', async () => {
    const errors = await validate(plainToInstance(RegisterProcedureDto, {
      procedureTypeId: '5d5fd221-e0c6-40ea-9631-37bf509f7781',
      name: 'Consulta',
      basePrice: 25,
      description: '<script>alert(1)</script>',
    }));

    expect(errors.find((error) => error.property === 'description')).toBeDefined();
  });
});
