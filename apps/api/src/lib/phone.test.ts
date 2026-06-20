import { describe, expect, it } from 'vitest';
import { maskPhoneE164 } from './phone.js';

describe('maskPhoneE164', () => {
  it('masks Indian E.164 numbers', () => {
    expect(maskPhoneE164('+911234567890')).toBe('+911******90');
  });

  it('returns placeholder for short values', () => {
    expect(maskPhoneE164('+91')).toBe('***');
    expect(maskPhoneE164('')).toBe('***');
  });
});
