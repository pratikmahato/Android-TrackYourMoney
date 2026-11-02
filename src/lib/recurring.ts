import NepaliDate from 'nepali-date-converter';

import { bsMonthRange, fromISODate, shiftBsMonth, toISODate, type Calendar } from '@/lib/dates';

/** Day of the month of an AD date, in the given calendar. */
export function dayOfMonth(iso: string, calendar: Calendar): number {
  return calendar === 'BS' ? new NepaliDate(fromISODate(iso)).getDate() : fromISODate(iso).getDate();
}

/**
 * The same day in the month after `iso`'s month, in the given calendar. A day the
 * month doesn't have becomes its last day (31 → 28 Feb), but the rule keeps its
 * original day, so it returns to 31 in months that have one.
 */
export function nextOccurrence(iso: string, day: number, calendar: Calendar): string {
  if (calendar === 'BS') {
    const bs = new NepaliDate(fromISODate(iso));
    const next = shiftBsMonth({ year: bs.getYear(), month: bs.getMonth() }, 1);
    const { start, end } = bsMonthRange(next);
    const length = Math.round((fromISODate(end).getTime() - fromISODate(start).getTime()) / 86_400_000) + 1;
    return toISODate(new NepaliDate(next.year, next.month, Math.min(day, length)).toJsDate());
  }
  const date = fromISODate(iso);
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const length = new Date(year, month + 1, 0).getDate();
  return toISODate(new Date(year, month, Math.min(day, length)));
}
