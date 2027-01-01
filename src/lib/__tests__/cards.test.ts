import {
  availableCredit,
  billDueDate,
  cardOwed,
  cardStatus,
  daysUntil,
  lastStatementDate,
  nextDueDate,
  positiveOrNull,
  reminderDay,
  statementCycle,
} from '@/lib/cards';

describe('credit cards', () => {
  it('treats an empty or zero limit as no limit', () => {
    expect(positiveOrNull(null)).toBeNull();
    expect(positiveOrNull(0)).toBeNull();
    expect(positiveOrNull(10_000_00)).toBe(10_000_00);
  });

  it('reads what is owed from a negative balance', () => {
    expect(cardOwed(-500_000)).toBe(500_000);
    expect(cardOwed(0)).toBe(0);
    expect(cardOwed(20_000)).toBe(0);
  });

  it('computes available credit', () => {
    expect(availableCredit(10_000_000, -2_500_000)).toBe(7_500_000);
    expect(availableCredit(10_000_000, 50_000)).toBe(10_050_000);
    expect(availableCredit(10_000_000, -12_000_000)).toBe(0);
    expect(availableCredit(null, -100)).toBeNull();
  });

  it('finds the next due date, rolling into next month', () => {
    expect(nextDueDate('2026-10-22', 25)).toBe('2026-10-25');
    expect(nextDueDate('2026-10-22', 22)).toBe('2026-10-22');
    expect(nextDueDate('2026-10-22', 5)).toBe('2026-11-05');
    expect(nextDueDate('2026-12-28', 5)).toBe('2027-01-05');
  });

  it('clamps due days to short months', () => {
    expect(nextDueDate('2027-02-01', 31)).toBe('2027-02-28');
    expect(nextDueDate('2026-11-01', 31)).toBe('2026-11-30');
  });

  it('works out the open statement cycle', () => {
    expect(statementCycle('2026-10-22', 15)).toEqual({ start: '2026-10-16', end: '2026-11-15' });
    expect(statementCycle('2026-10-10', 15)).toEqual({ start: '2026-09-16', end: '2026-10-15' });
    expect(statementCycle('2026-10-15', 15)).toEqual({ start: '2026-09-16', end: '2026-10-15' });
    expect(statementCycle('2027-01-05', 20)).toEqual({ start: '2026-12-21', end: '2027-01-20' });
  });

  it('reminds three days early, within the 28th', () => {
    expect(reminderDay(25)).toBe(22);
    expect(reminderDay(2)).toBe(1);
    expect(reminderDay(31)).toBe(28);
  });

  it('counts days between dates', () => {
    expect(daysUntil('2026-10-22', '2026-10-25')).toBe(3);
    expect(daysUntil('2026-12-30', '2027-01-02')).toBe(3);
  });

  // A card with its statement on the 26th and payment due on the 10th.
  const card = { statement_day: 26, due_day: 10 };

  it('finds the last closed statement and when its bill is due', () => {
    expect(lastStatementDate('2027-01-01', 26)).toBe('2026-12-26');
    expect(lastStatementDate('2027-01-26', 26)).toBe('2026-12-26');
    expect(lastStatementDate('2027-01-27', 26)).toBe('2027-01-26');
    expect(billDueDate('2026-12-26', 10)).toBe('2027-01-10');
    expect(billDueDate('2027-01-26', 10)).toBe('2027-02-10');
  });

  it('puts purchases after the statement on the next bill', () => {
    // Owes 8,000: 5,000 from the 26 Dec statement, 3,000 spent since.
    const status = cardStatus({ ...card, balance: -800_000 }, '2027-01-01', 300_000);
    expect(status.billDue).toBe(500_000);
    expect(status.nextBill).toBe(300_000);
    expect(status.dueDate).toBe('2027-01-10');
    expect(status.daysLeft).toBe(9);
    expect(status.cycle).toEqual({ start: '2026-12-27', end: '2027-01-26' });
  });

  it('settles the older bill first when paying', () => {
    // Paid the 5,000 bill: only the new 3,000 is left, on the next bill.
    const status = cardStatus({ ...card, balance: -300_000 }, '2027-01-05', 300_000);
    expect(status.billDue).toBe(0);
    expect(status.nextBill).toBe(300_000);
  });

  it('flags a bill as overdue after its due date', () => {
    const status = cardStatus({ ...card, balance: -500_000 }, '2027-01-12', 0);
    expect(status.billDue).toBe(500_000);
    expect(status.daysLeft).toBe(-2);
  });

  it('counts everything as due without a statement day', () => {
    const status = cardStatus({ statement_day: null, due_day: 10, balance: -800_000 }, '2027-01-01', 0);
    expect(status.billDue).toBe(800_000);
    expect(status.nextBill).toBe(0);
    expect(status.dueDate).toBe('2027-01-10');
  });
});
