import { describe, expect, it } from 'vitest';
import { sellableBatchWhere } from './sellable-stock.js';

describe('sellableBatchWhere', () => {
  it('requires positive stock and includes the current UTC day without changing the reference date', () => {
    const now = new Date('2026-12-12T23:30:00-05:00');

    expect(sellableBatchWhere(now)).toEqual({
      availableQuantity: { gt: 0 },
      expirationDate: { gte: new Date('2026-12-13T00:00:00Z') },
    });
    expect(now.toISOString()).toBe('2026-12-13T04:30:00.000Z');
  });
});
