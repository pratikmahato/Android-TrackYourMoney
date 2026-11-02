import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import {
  Amount,
  Button,
  Card,
  Chip,
  ChipRow,
  Icon,
  IconButton,
  Input,
  Notice,
  ProgressBar,
  Screen,
  SectionHeader,
  SummaryCard,
} from '@/components/ui';
import { Size, Space } from '@/constants/theme';
import {
  addLoanPayments,
  defaultAccount,
  listAccounts,
  listLoans,
  listPaymentsForLoans,
  type Loan,
  type LoanDirection,
  type LoanPayment,
} from '@/db/repo';
import { useFocusData } from '@/hooks/use-focus-data';
import { useSingleFlight } from '@/hooks/use-single-flight';
import { useTheme } from '@/hooks/use-theme';
import { usePrefs } from '@/i18n/prefs';
import { toISODate } from '@/lib/dates';
import { haptic } from '@/lib/haptics';
import { ACCOUNT_KIND_ICON } from '@/lib/icons';
import { allocateRepayment, groupLoans, loanRemaining, personKey } from '@/lib/loans';
import { formatAmount, parseAmountInput, sanitizeAmountInput } from '@/lib/money';
import { txnErrorMessage } from '@/lib/txn-error-message';
import { validateTransaction } from '@/lib/validation';

type HistoryEntry =
  | { kind: 'loan'; key: string; date: string; loan: Loan }
  | { kind: 'repaid'; key: string; date: string; amount: number; account_id: number | null };

/**
 * Loans and repayments, newest first. A repayment split across several loans is
 * stored as one row per loan; rows from the same day and account are shown as one.
 */
function buildHistory(loans: Loan[], payments: LoanPayment[]): HistoryEntry[] {
  const repaid = new Map<string, Extract<HistoryEntry, { kind: 'repaid' }>>();
  for (const p of payments) {
    const key = `repaid:${p.date}:${p.account_id ?? 'none'}`;
    const entry = repaid.get(key);
    if (entry) entry.amount += p.amount;
    else repaid.set(key, { kind: 'repaid', key, date: p.date, amount: p.amount, account_id: p.account_id });
  }
  const entries: HistoryEntry[] = [
    ...repaid.values(),
    ...loans.map((loan) => ({ kind: 'loan' as const, key: `loan:${loan.id}`, date: loan.date, loan })),
  ];
  // Newest first; on the same day, repayments sit above the loan they follow.
  return entries.sort((a, b) => b.date.localeCompare(a.date) || (a.kind === 'repaid' ? -1 : 1));
}

export default function LoanPersonScreen() {
  const db = useSQLiteContext();
  const theme = useTheme();
  const { t, money, num, shortDate } = usePrefs();
  const params = useLocalSearchParams<{ person: string; direction: LoanDirection }>();
  const direction: LoanDirection = params.direction === 'borrowed' ? 'borrowed' : 'lent';
  const key = personKey(params.person ?? '');
  const today = toISODate(new Date());

  const load = useCallback(
    async (db: SQLiteDatabase) => {
      const [all, accounts] = await Promise.all([listLoans(db), listAccounts(db)]);
      const loans = all.filter((l) => l.direction === direction && personKey(l.person) === key);
      const payments = await listPaymentsForLoans(
        db,
        loans.map((l) => l.id)
      );
      return { loans, payments, accounts };
    },
    [direction, key]
  );
  const [data, reload] = useFocusData(load);
  const [repaying, setRepaying] = useState(false);
  const [runRepayment, savingRepayment] = useSingleFlight();
  const [amountText, setAmountText] = useState('');
  const [accountId, setAccountId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const back = <IconButton icon="chevronLeft" label={t('add.close')} onPress={() => router.back()} />;
  if (!data) return null;
  const { loans, payments, accounts } = data;
  const group = groupLoans(loans, today)[0];
  if (!group) {
    // Every loan with this person was deleted.
    return (
      <Screen title={params.person ?? t('loan.title')} headerLeft={back}>
        {null}
      </Screen>
    );
  }

  const lent = direction === 'lent';
  const color = lent ? theme.income : theme.expense;
  const history = buildHistory(loans, payments);
  const accountName = (id: number | null) =>
    id === null ? t('loan.noAccount') : (accounts.find((a) => a.id === id)?.name ?? '—');

  function startRepayment() {
    haptic.select();
    const oldestOpen = [...group.loans].reverse().find((l) => !l.settled && loanRemaining(l) > 0);
    setAmountText(formatAmount(group.remaining, { symbol: false }));
    setAccountId(oldestOpen?.account_id ?? defaultAccount(accounts)?.id ?? null);
    setError(null);
    setRepaying(true);
  }

  async function saveRepayment() {
    const amount = parseAmountInput(amountText);
    if (amount === null) {
      haptic.warn();
      setError(t('add.noAmount'));
      return;
    }
    if (amount > group.remaining) {
      haptic.warn();
      setError(t('loan.tooMuchAll').replace('{amount}', money(group.remaining)));
      return;
    }
    // Repaying what you borrowed takes money out; being repaid brings it in.
    if (!lent && accountId !== null) {
      const invalid = validateTransaction(
        { amount, type: 'expense', accountId, toAccountId: null },
        await listAccounts(db)
      );
      if (invalid?.code === 'insufficient' || invalid?.code === 'overLimit') {
        haptic.warn();
        setError(txnErrorMessage(invalid, t, money));
        return;
      }
    }
    const parts = allocateRepayment(group.loans, amount);
    await addLoanPayments(
      db,
      parts.map((p) => ({ loan_id: p.loanId, amount: p.amount, account_id: accountId, date: today }))
    );
    haptic.success();
    setRepaying(false);
    reload();
  }

  return (
    <Screen
      eyebrow={lent ? t('loan.youLent') : t('loan.youBorrowed')}
      title={group.person}
      headerLeft={back}>
      <SummaryCard>
        <ThemedText type="label" style={{ color: theme.onSummaryMuted }}>
          {group.settled ? t('loan.isSettled') : lent ? t('loan.toReceive') : t('loan.toPay')}
        </ThemedText>
        <Amount type="display" color={theme.onSummary}>
          {money(group.settled ? group.amount : group.remaining)}
        </Amount>
        <ProgressBar fraction={group.paid / group.amount} color={theme.gold} />
        <ThemedText type="label" style={{ color: theme.onSummaryMuted }}>
          {t('loan.paidOf').replace('{paid}', money(group.paid)).replace('{total}', money(group.amount))}
        </ThemedText>
      </SummaryCard>
      {group.nextDue && (
        <ThemedText type="label" style={{ color: group.overdue ? theme.expense : theme.textSecondary }}>
          {(group.overdue ? t('loan.overdueSince') : t('loan.dueOn')).replace('{date}', shortDate(group.nextDue))}
        </ThemedText>
      )}

      {!group.settled &&
        (repaying ? (
          <Card>
            <Input
              value={amountText}
              onChangeText={(v) => {
                setError(null);
                setAmountText(sanitizeAmountInput(v));
              }}
              placeholder={t('loan.repaymentAmount')}
              accessibilityLabel={t('loan.repaymentAmount')}
              keyboardType="decimal-pad"
              autoFocus
            />
            {group.loans.filter((l) => !l.settled).length > 1 && (
              <ThemedText type="label" themeColor="textSecondary">
                {t('loan.oldestFirst')}
              </ThemedText>
            )}
            <ThemedText type="label" themeColor="textSecondary">
              {lent ? t('loan.receivedInto') : t('loan.paidFrom')}
            </ThemedText>
            <ChipRow>
              {accounts.map((a) => (
                <Chip
                  key={a.id}
                  label={a.name}
                  icon={ACCOUNT_KIND_ICON[a.kind]}
                  selected={accountId === a.id}
                  onPress={() => {
                    setError(null);
                    setAccountId(a.id);
                  }}
                />
              ))}
              <Chip
                label={t('loan.noAccount')}
                icon="pencil"
                selected={accountId === null}
                onPress={() => setAccountId(null)}
              />
            </ChipRow>
            {error && <Notice tone="danger" message={error} />}
            <View style={styles.actions}>
              <View style={styles.flex}>
                <Button label={t('add.cancel')} variant="secondary" onPress={() => setRepaying(false)} />
              </View>
              <View style={styles.flex}>
                <Button
                  label={t('loan.saveRepayment')}
                  icon="checkmark"
                  loading={savingRepayment}
                  onPress={() => runRepayment(saveRepayment)}
                />
              </View>
            </View>
          </Card>
        ) : (
          <Button label={t('loan.recordRepayment')} icon="plus" onPress={startRepayment} />
        ))}

      <SectionHeader
        title={t('loan.history')}
        action={{
          label: t('loan.addMore'),
          onPress: () =>
            router.push({ pathname: '/loans/new', params: { person: group.person, direction: group.direction } }),
        }}
      />
      <ThemedText type="label" themeColor="textSecondary">
        {group.loans.length === 1
          ? t('loan.oneLoan')
          : num(t('loan.manyLoans').replace('{count}', String(group.loans.length)))}
      </ThemedText>
      <Card>
        {history.map((entry) =>
          entry.kind === 'loan' ? (
            <Pressable
              key={entry.key}
              accessibilityRole="button"
              onPress={() => {
                haptic.tap();
                router.push({ pathname: '/loans/[id]', params: { id: String(entry.loan.id) } });
              }}
              style={({ pressed }) => [styles.entry, pressed && { opacity: 0.7 }]}>
              <View style={styles.flex}>
                <ThemedText type="bodyMedium">{lent ? t('loan.given') : t('loan.taken')}</ThemedText>
                <ThemedText type="label" themeColor="textSecondary" numberOfLines={1}>
                  {shortDate(entry.loan.date)} ·{' '}
                  {entry.loan.settled
                    ? t('loan.isSettled')
                    : t('loan.left').replace('{amount}', money(loanRemaining(entry.loan)))}
                  {entry.loan.note ? ` · ${entry.loan.note}` : ''}
                </ThemedText>
              </View>
              <Amount>{money(entry.loan.amount)}</Amount>
              <Icon id="chevronRight" size={14} color={theme.textSecondary} />
            </Pressable>
          ) : (
            <View key={entry.key} style={styles.entry}>
              <View style={styles.flex}>
                <ThemedText type="bodyMedium">{t('loan.repaid')}</ThemedText>
                <ThemedText type="label" themeColor="textSecondary" numberOfLines={1}>
                  {shortDate(entry.date)} · {accountName(entry.account_id)}
                </ThemedText>
              </View>
              <Amount color={color}>{money(entry.amount)}</Amount>
            </View>
          )
        )}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  entry: { flexDirection: 'row', alignItems: 'center', gap: Space.md, minHeight: Size.touch },
  actions: { flexDirection: 'row', gap: Space.md },
});
