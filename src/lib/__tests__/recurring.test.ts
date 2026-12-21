import NepaliDate from 'nepali-date-converter';

import { fromISODate } from '@/lib/dates';
import { dayOfMonth, nextOccurrence } from '@/lib/recurring';

describe('recurring dates (AD)', () => {
  it('moves to the same day next month', () => {
    expect(nextOccurrence('2026-10-05', 5, 'AD')).toBe('2026-11-05');
    expect(nextOccurrence('2026-12-15', 15, 'AD')).toBe('2027-01-15');
  });

  it('uses the last day when a month is shorter, then returns to the original day', () => {
    expect(nextOccurrence('2027-01-31', 31, 'AD')).toBe('2027-02-28');
    expect(nextOccurrence('2027-02-28', 31, 'AD')).toBe('2027-03-31');
    expect(nextOccurrence('2028-01-30', 30, 'AD')).toBe('2028-02-29');
  });

  it('reads the day of the month', () => {
    expect(dayOfMonth('2026-11-02', 'AD')).toBe(2);
  });
});

describe('recurring dates (BS)', () => {
  const bs = (iso: string) => new NepaliDate(fromISODate(iso));

  it('moves to the same BS day in the next BS month', () => {
    const start = '2026-11-02';
    const day = dayOfMonth(start, 'BS');
    const next = nextOccurrence(start, day, 'BS');
    const a = bs(start);
    const b = bs(next);
    expect(b.getDate()).toBe(day);
    expect(b.getYear() * 12 + b.getMonth()).toBe(a.getYear() * 12 + a.getMonth() + 1);
  });

  it('crosses the BS new year', () => {
    // 1 Chaitra 2082 → 1 Baisakh 2083.
    const start = new NepaliDate(2082, 11, 1).toJsDate();
    const iso = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
    const next = bs(nextOccurrence(iso, 1, 'BS'));
    expect([next.getYear(), next.getMonth(), next.getDate()]).toEqual([2083, 0, 1]);
  });

  it('clamps day 32 to the length of a shorter BS month', () => {
    // Every BS month has at least 29 days and at most 32; the result stays in the next month.
    const start = new NepaliDate(2083, 2, 1).toJsDate();
    const iso = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
    const next = bs(nextOccurrence(iso, 32, 'BS'));
    expect(next.getMonth()).toBe(3);
    expect(next.getDate()).toBeGreaterThanOrEqual(29);
  });
});
