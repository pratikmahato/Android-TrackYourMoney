import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import {
  Amount,
  Card,
  EmptyState,
  Icon,
  IconButton,
  ProgressBar,
  Screen,
  Segmented,
  SummaryCard,
  TextButton,
} from '@/components/ui';
import { Space } from '@/constants/theme';
import { listLoans, type Loan } from '@/db/repo';
import { useFocusData } from '@/hooks/use-focus-data';
import { useTheme } from '@/hooks/use-theme';
import { usePrefs } from '@/i18n/prefs';
import { toISODate } from '@/lib/dates';
import { haptic } from '@/lib/haptics';
import { groupLoans, summarizeLoans, type LoanGroup } from '@/lib/loans';

export default function LoansScreen() {
  const theme = useTheme();
  const { t, money, num } = usePrefs();
  const [loans] = useFocusData(listLoans);
  const [view, setView] = useState<'active' | 'settled'>('active');
  const today = toISODate(new Date());

  const summary = summarizeLoans(loans ?? [], today);
  const shown = groupLoans(loans ?? [], today).filter((g) => (view === 'active' ? !g.settled : g.settled));

  return (
    <Screen
      title={t('loan.title')}
      headerLeft={<IconButton icon="chevronLeft" label={t('add.close')} onPress={() => router.back()} />}
      headerRight={<TextButton label={t('loan.add')} onPress={() => router.push('/loans/new')} />}>
      <SummaryCard style={styles.summary}>
        <View style={styles.summaryItem}>
          <ThemedText type="label" style={{ color: theme.onSummaryMuted }}>
            {t('loan.toReceive')}
          </ThemedText>
          <Amount type="h2" color={theme.onSummary}>
            {money(summary.toReceive)}
          </Amount>
        </View>
        <View style={[styles.divider, { backgroundColor: theme.onSummaryMuted }]} />
        <View style={styles.summaryItem}>
          <ThemedText type="label" style={{ color: theme.onSummaryMuted }}>
            {t('loan.toPay')}
          </ThemedText>
          <Amount type="h2" color={theme.onSummary}>
            {money(summary.toPay)}
          </Amount>
        </View>
      </SummaryCard>
      {summary.overdue > 0 && (
        <ThemedText type="label" style={{ color: theme.expense }}>
          {num(t('loan.overdue').replace('{count}', String(summary.overdue)))}
        </ThemedText>
      )}

      <Segmented
        accessibilityLabel={t('loan.title')}
        options={[
          { value: 'active', label: t('loan.active') },
          { value: 'settled', label: t('loan.settled') },
        ]}
        value={view}
        onChange={setView}
      />

      {loans && shown.length === 0 && (
        <Card>
          <EmptyState
            icon="family"
            title={t('loan.emptyTitle')}
            subtitle={view === 'active' ? t('loan.emptySubtitle') : t('loan.emptySettled')}
          />
        </Card>
      )}

      {shown.map((group) => (
        <PersonCard key={group.key} group={group} />
      ))}
    </Screen>
  );
}

function PersonCard({ group }: { group: LoanGroup<Loan> }) {
  const theme = useTheme();
  const { t, money, num, shortDate } = usePrefs();
  const lent = group.direction === 'lent';
  const color = lent ? theme.income : theme.expense;
  const count = group.loans.length;

  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        haptic.tap();
        router.push({ pathname: '/loans/person', params: { person: group.person, direction: group.direction } });
      }}
      style={({ pressed }) => pressed && { opacity: 0.7 }}>
      <Card>
        <View style={styles.row}>
          <View style={styles.flex}>
            <ThemedText type="h4" numberOfLines={1}>
              {group.person}
            </ThemedText>
            <ThemedText type="label" themeColor="textSecondary">
              {lent ? t('loan.youLent') : t('loan.youBorrowed')} ·{' '}
              {count === 1 ? shortDate(group.latestDate) : num(t('loan.manyLoans').replace('{count}', String(count)))}
            </ThemedText>
          </View>
          <View style={styles.right}>
            <Amount color={group.settled ? theme.textSecondary : color}>
              {group.settled ? money(group.amount) : t('loan.left').replace('{amount}', money(group.remaining))}
            </Amount>
            <Icon id="chevronRight" size={14} color={theme.textSecondary} />
          </View>
        </View>
        {!group.settled && (
          <>
            <ProgressBar fraction={group.paid / group.amount} color={color} />
            <View style={styles.row}>
              <ThemedText type="label" themeColor="textSecondary" style={styles.flex}>
                {t('loan.paidOf').replace('{paid}', money(group.paid)).replace('{total}', money(group.amount))}
              </ThemedText>
              {group.nextDue && (
                <ThemedText type="label" style={{ color: group.overdue ? theme.expense : theme.textSecondary }}>
                  {(group.overdue ? t('loan.overdueSince') : t('loan.dueOn')).replace(
                    '{date}',
                    shortDate(group.nextDue)
                  )}
                </ThemedText>
              )}
            </View>
          </>
        )}
      </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  summary: { flexDirection: 'row', alignItems: 'center' },
  summaryItem: { flex: 1, alignItems: 'center', gap: Space.xs },
  divider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', opacity: 0.4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Space.md },
  right: { flexDirection: 'row', alignItems: 'center', gap: Space.xs },
});
