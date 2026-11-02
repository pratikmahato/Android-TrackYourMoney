import { allocateRepayment, groupLoans, isOverdue, loanRemaining, recentPeople, summarizeLoans } from '@/lib/loans';

type TestLoan = Parameters<typeof summarizeLoans>[0][number];

const loan = (over: Partial<TestLoan>): TestLoan => ({
  person: 'Ram',
  direction: 'lent',
  amount: 100_000,
  paid: 0,
  settled: 0,
  due_date: null,
  ...over,
});

describe('loans', () => {
  it('computes what is left, never below zero', () => {
    expect(loanRemaining({ amount: 100_000, paid: 30_000 })).toBe(70_000);
    expect(loanRemaining({ amount: 100_000, paid: 120_000 })).toBe(0);
  });

  it('is overdue only when open, past due, and not fully paid', () => {
    expect(isOverdue(loan({ due_date: '2026-10-01' }), '2026-10-22')).toBe(true);
    expect(isOverdue(loan({ due_date: '2026-10-22' }), '2026-10-22')).toBe(false);
    expect(isOverdue(loan({ due_date: '2026-10-01', settled: 1 }), '2026-10-22')).toBe(false);
    expect(isOverdue(loan({ due_date: '2026-10-01', paid: 100_000 }), '2026-10-22')).toBe(false);
    expect(isOverdue(loan({}), '2026-10-22')).toBe(false);
  });

  it('sums open loans by direction', () => {
    const loans = [
      loan({ amount: 100_000, paid: 25_000 }),
      loan({ direction: 'borrowed', amount: 50_000, due_date: '2026-09-01' }),
      loan({ amount: 999_999, settled: 1 }),
    ];
    expect(summarizeLoans(loans, '2026-10-22')).toEqual({ toReceive: 75_000, toPay: 50_000, overdue: 1 });
  });

  describe('groupLoans', () => {
    const rec = (over: Partial<TestLoan> & { id: number; date: string }) => ({ ...loan({}), ...over });

    it('groups by person (ignoring case and spaces) and keeps lent and borrowed apart', () => {
      const groups = groupLoans(
        [
          rec({ id: 1, date: '2026-10-01', person: 'Ram', amount: 100_000 }),
          rec({ id: 2, date: '2026-10-10', person: ' ram ', amount: 50_000, paid: 20_000 }),
          rec({ id: 3, date: '2026-10-05', person: 'Ram', direction: 'borrowed', amount: 30_000 }),
          rec({ id: 4, date: '2026-09-01', person: 'Sita', amount: 10_000, paid: 10_000, settled: 1 }),
        ],
        '2026-10-22'
      );
      expect(groups.map((g) => [g.key, g.loans.map((l) => l.id), g.remaining, g.settled])).toEqual([
        ['lent:ram', [2, 1], 130_000, false],
        ['borrowed:ram', [3], 30_000, false],
        ['lent:sita', [4], 0, true],
      ]);
      expect(groups[0].person).toBe('ram');
      expect(groups[0]).toMatchObject({ amount: 150_000, paid: 20_000 });
      expect(groups[2]).toMatchObject({ amount: 10_000, paid: 10_000 });
    });

    it('counts only open loans while any are open, and finds the earliest due date', () => {
      const [group] = groupLoans(
        [
          rec({ id: 1, date: '2026-08-01', amount: 40_000, paid: 40_000, settled: 1, due_date: '2026-08-10' }),
          rec({ id: 2, date: '2026-10-01', amount: 100_000, due_date: '2026-11-30' }),
          rec({ id: 3, date: '2026-10-02', amount: 20_000, due_date: '2026-10-15' }),
        ],
        '2026-10-22'
      );
      expect(group).toMatchObject({ amount: 120_000, paid: 0, remaining: 120_000 });
      expect(group).toMatchObject({ nextDue: '2026-10-15', overdue: true });
    });
  });

  describe('allocateRepayment', () => {
    const open = [
      { id: 2, date: '2026-10-25', amount: 200_000, paid: 0, settled: 0 },
      { id: 1, date: '2026-10-12', amount: 100_000, paid: 0, settled: 0 },
      { id: 3, date: '2026-10-01', amount: 50_000, paid: 50_000, settled: 1 },
    ];

    it('clears the oldest open loan first, then the next', () => {
      expect(allocateRepayment(open, 150_000)).toEqual([
        { loanId: 1, amount: 100_000 },
        { loanId: 2, amount: 50_000 },
      ]);
    });

    it('counts what was already repaid and never allocates past what is owed', () => {
      const partly = [{ ...open[1], paid: 70_000 }, open[0]];
      expect(allocateRepayment(partly, 20_000)).toEqual([{ loanId: 1, amount: 20_000 }]);
      expect(allocateRepayment(partly, 999_999)).toEqual([
        { loanId: 1, amount: 30_000 },
        { loanId: 2, amount: 200_000 },
      ]);
    });

    it('breaks same-day ties by the order the loans were added', () => {
      const sameDay = [
        { id: 9, date: '2026-10-01', amount: 10_000, paid: 0, settled: 0 },
        { id: 4, date: '2026-10-01', amount: 10_000, paid: 0, settled: 0 },
      ];
      expect(allocateRepayment(sameDay, 15_000)).toEqual([
        { loanId: 4, amount: 10_000 },
        { loanId: 9, amount: 5_000 },
      ]);
    });
  });

  it('lists distinct recent people, ignoring case', () => {
    expect(recentPeople([{ person: 'Sita' }, { person: 'ram' }, { person: 'SITA ' }, { person: 'Hari' }])).toEqual([
      'Sita',
      'ram',
      'Hari',
    ]);
  });
});
