import { describe, expect, it } from 'vitest';
import { BATCH_ENTRY_MESSAGES as M, getFirstAllowedExpirationDate, getLocalTodayString, validateBatchEntryDraft } from './batch-entry';

const base = {
  productId: 'product-1',
  code: 'LOT-001',
  initialQuantity: '10',
};

describe('batch entry expiration date validation', () => {
  it('rejects dates before today and today with distinct messages', () => {
    const today = getLocalTodayString();
    const yesterdayDate = new Date();
    yesterdayDate.setDate(yesterdayDate.getDate() - 1);
    const yesterday = getLocalTodayString(yesterdayDate);

    expect(validateBatchEntryDraft({ ...base, expirationDate: yesterday })).toMatchObject({
      valid: false,
      errors: { expirationDate: M.expirationExpired },
    });
    expect(validateBatchEntryDraft({ ...base, expirationDate: today })).toMatchObject({
      valid: false,
      errors: { expirationDate: M.expirationToday },
    });
  });

  it('accepts a future date, rejects invalid dates and requires a value', () => {
    const future = getFirstAllowedExpirationDate();

    expect(validateBatchEntryDraft({ ...base, expirationDate: future })).toMatchObject({
      valid: true,
      value: { expirationDate: future },
    });
    expect(validateBatchEntryDraft({ ...base, expirationDate: '2027-02-30' })).toMatchObject({
      errors: { expirationDate: M.expirationInvalid },
    });
    expect(validateBatchEntryDraft({ ...base, expirationDate: '' })).toMatchObject({
      errors: { expirationDate: M.expirationRequired },
    });
  });

  it('sets the date-picker minimum using the next local calendar day across month boundaries', () => {
    expect(getFirstAllowedExpirationDate(new Date('2027-01-01T04:59:59.000Z'))).toBe('2027-01-01');
  });
});
