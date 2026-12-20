import { describe, expect, it } from 'vitest';
import { createExpiredBatchesPdf } from './expired-batches-report.pdf.js';

describe('createExpiredBatchesPdf HU-14', () => {
  it('paginates long reports and repeats the table heading on continuation pages', () => {
    const rows = Array.from({ length: 70 }, (_, index) => ({
      productName: `Producto caducado ${index + 1}`,
      categoryName: 'Higiene',
      batchCode: `L-${String(index + 1).padStart(3, '0')}`,
      expirationDate: '01/11/2026',
      expiredUnits: 2,
    }));
    const pdf = createExpiredBatchesPdf({
      companyName: 'VetManage', generatedAt: '04/12/2026, 11:30', managerName: 'María Pérez', rows,
    }).toString('ascii');

    expect(pdf).toMatch(/\/Count [2-9]\d*/);
    expect(pdf.match(/<50726F647563746F>/g)?.length).toBeGreaterThanOrEqual(2);
    expect(pdf).toContain('0.090 0.180 0.320 rg');
    expect(pdf).toContain('0.120 0.620 0.620 rg');
    expect(pdf).toContain('Total de lotes caducados: 70'.split('').map((character) => character.charCodeAt(0).toString(16).padStart(2, '0')).join('').toUpperCase());
    expect(pdf).toContain('Total de unidades caducadas: 140'.split('').map((character) => character.charCodeAt(0).toString(16).padStart(2, '0')).join('').toUpperCase());
  });
});
