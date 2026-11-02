type LoanLike = {
  person: string;
  direction: 'lent' | 'borrowed';
  amount: number;
  paid: number;
  settled: number;
  due_date: string | null;
};

export function loanRemaining(loan: Pick<LoanLike, 'amount' | 'paid'>): number {
  return Math.max(0, loan.amount - loan.paid);
}

export function isOverdue(loan: LoanLike, today: string): boolean {
  return !loan.settled && loan.due_date !== null && loan.due_date < today && loanRemaining(loan) > 0;
}

/** What others owe you and what you owe, over loans that are still open. */
export function summarizeLoans(loans: LoanLike[], today: string) {
  let toReceive = 0;
  let toPay = 0;
  let overdue = 0;
  for (const loan of loans) {
    if (loan.settled) continue;
    if (loan.direction === 'lent') toReceive += loanRemaining(loan);
    else toPay += loanRemaining(loan);
    if (isOverdue(loan, today)) overdue += 1;
  }
  return { toReceive, toPay, overdue };
}

/** Distinct people from past loans, most recent first, for quick picking. */
export function recentPeople(loans: Pick<LoanLike, 'person'>[], limit = 8): string[] {
  const seen = new Map<string, string>();
  for (const { person } of loans) {
    const key = personKey(person);
    if (key && !seen.has(key)) seen.set(key, person.trim());
  }
  return [...seen.values()].slice(0, limit);
}

/** Names match regardless of case and surrounding spaces ("Ram dai" = "ram dai "). */
export function personKey(person: string): string {
  return person.trim().toLocaleLowerCase();
}

type GroupableLoan = LoanLike & { id: number; date: string };

export type LoanGroup<L extends GroupableLoan> = {
  key: string;
  /** Name as written on the most recent loan. */
  person: string;
  direction: LoanLike['direction'];
  /** Newest first. */
  loans: L[];
  /** True once every loan with this person (in this direction) is settled. */
  settled: boolean;
  /** Open loans only, or all loans once the group is settled. */
  amount: number;
  paid: number;
  remaining: number;
  /** Earliest due date among open loans that still have money left. */
  nextDue: string | null;
  overdue: boolean;
  latestDate: string;
};

/** One group per person and direction, so lent and borrowed with the same person stay apart. */
export function groupLoans<L extends GroupableLoan>(loans: L[], today: string): LoanGroup<L>[] {
  const groups = new Map<string, L[]>();
  for (const loan of loans) {
    const key = `${loan.direction}:${personKey(loan.person)}`;
    const list = groups.get(key);
    if (list) list.push(loan);
    else groups.set(key, [loan]);
  }

  return [...groups.entries()]
    .map(([key, list]) => {
      const sorted = [...list].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
      const open = sorted.filter((l) => !l.settled);
      const counted = open.length > 0 ? open : sorted;
      const dues = open
        .filter((l) => l.due_date !== null && loanRemaining(l) > 0)
        .map((l) => l.due_date as string)
        .sort();
      return {
        key,
        person: sorted[0].person.trim(),
        direction: sorted[0].direction,
        loans: sorted,
        settled: open.length === 0,
        amount: counted.reduce((sum, l) => sum + l.amount, 0),
        paid: counted.reduce((sum, l) => sum + Math.min(l.paid, l.amount), 0),
        remaining: open.reduce((sum, l) => sum + loanRemaining(l), 0),
        nextDue: dues[0] ?? null,
        overdue: open.some((l) => isOverdue(l, today)),
        latestDate: sorted[0].date,
      };
    })
    .sort((a, b) => b.latestDate.localeCompare(a.latestDate));
}

/**
 * Splits one repayment across a person's open loans, oldest first.
 * Returns how much goes to each loan; any amount beyond what is owed is left unallocated.
 */
export function allocateRepayment(
  loans: (Pick<LoanLike, 'amount' | 'paid' | 'settled'> & { id: number; date: string })[],
  amount: number
): { loanId: number; amount: number }[] {
  const oldestFirst = loans
    .filter((l) => !l.settled && loanRemaining(l) > 0)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  const parts: { loanId: number; amount: number }[] = [];
  let left = amount;
  for (const loan of oldestFirst) {
    if (left <= 0) break;
    const part = Math.min(left, loanRemaining(loan));
    parts.push({ loanId: loan.id, amount: part });
    left -= part;
  }
  return parts;
}
