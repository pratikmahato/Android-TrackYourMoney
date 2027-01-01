import { router, type Href } from 'expo-router';
import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { useState } from 'react';
import { Alert as Dialog, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { TransactionRow } from '@/components/transaction-row';
import { TransactionSheet } from '@/components/transaction-sheet';
import {
  Amount,
  Button,
  Card,
  Chip,
  ChipRow,
  EmptyState,
  Fab,
  Icon,
  IconButton,
  IconTile,
  ProgressBar,
  Screen,
  SectionHeader,
  SummaryCard,
  withAlpha,
} from '@/components/ui';
import { Radius, Size, Space, Type } from '@/constants/theme';
import { LAST_BACKUP_SETTING } from '@/db/backup';
import {
  budgetLines,
  cardStatuses,
  countPendingSms,
  getSettings,
  listDueRecurring,
  listLoans,
  listAccounts,
  listCategories,
  listTransactions,
  recordRecurring,
  setRecurringNext,
  totalsForRange,
  type RecurringRule,
  type Transaction,
} from '@/db/repo';
import { useSingleFlight } from '@/hooks/use-single-flight';
import { useFocusData } from '@/hooks/use-focus-data';
import { moveQueuedSms } from '@/lib/android-sms';
import { useResetOnBlur } from '@/hooks/use-reset-on-blur';
import { useTheme } from '@/hooks/use-theme';
import { usePrefs } from '@/i18n/prefs';
import { addDays, bsMonthOf, bsMonthRange, daysLeftInBsMonth, toISODate } from '@/lib/dates';
import { haptic } from '@/lib/haptics';
import { ACCOUNT_KIND_COLOR, ACCOUNT_KIND_ICON, type IconId } from '@/lib/icons';
import { daysSinceBackup } from '@/lib/backup';
import { summarizeLoans } from '@/lib/loans';
import { nextOccurrence } from '@/lib/recurring';
import { recurringLabel, syncRecurringReminders } from '@/lib/reminders';
import { txnErrorMessage } from '@/lib/txn-error-message';
import { validateTransaction } from '@/lib/validation';

const ALL_TIME = { start: '0000-01-01', end: '9999-12-31' };
const EXAMPLES = ['khana 250', 'hijo bhada 15 hajar', 'तलब ५० हजार', 'pathao 180'];
/** Budget usage at which the bar switches to the warning color. */
const WARN_AT = 0.85;
/** A card bill is flagged on Home this many days before it is due. */
const CARD_ALERT_DAYS = 3;
/** Home suggests a backup once this many days have passed since the last one. */
const BACKUP_ALERT_DAYS = 30;
/** Recent transactions shown on Home; the rest are in Activity. */
const RECENT_COUNT = 6;

async function loadHome(db: SQLiteDatabase) {
  const today = toISODate(new Date());
  const month = bsMonthOf(today);
  const range = bsMonthRange(month);
  const [accounts, categories, totals, budgets, recent, pendingSms, loans, due, settings] = await Promise.all([
    listAccounts(db),
    listCategories(db, { includeRemoved: true }),
    totalsForRange(db, range),
    budgetLines(db, month, range),
    listTransactions(db, ALL_TIME, RECENT_COUNT),
    countPendingSms(db),
    listLoans(db),
    listDueRecurring(db, today),
    getSettings(db),
  ]);
  const planned = budgets.filter((b) => b.limit !== null);
  const budget = planned.length
    ? {
        limit: planned.reduce((s, b) => s + (b.limit ?? 0), 0),
        spent: planned.reduce((s, b) => s + b.spent, 0),
        daysLeft: daysLeftInBsMonth(today),
      }
    : null;
  const loanSummary = summarizeLoans(loans, today);
  const hasLoans = loans.some((l) => !l.settled);
  const backupAge = daysSinceBackup(settings[LAST_BACKUP_SETTING], today);
  const cards = await cardStatuses(db, accounts, today);
  return {
    today,
    month,
    accounts,
    cards,
    categories,
    totals,
    budget,
    recent,
    pendingSms,
    loanSummary,
    hasLoans,
    due,
    backupAge,
  };
}

/** Consecutive transactions grouped under their date, newest first (as listed). */
function groupByDay(txns: Transaction[]) {
  const groups: { date: string; txns: Transaction[] }[] = [];
  for (const txn of txns) {
    const last = groups.at(-1);
    if (last && last.date === txn.date) last.txns.push(txn);
    else groups.push({ date: txn.date, txns: [txn] });
  }
  return groups;
}

export default function HomeScreen() {
  const db = useSQLiteContext();
  const theme = useTheme();
  const { t, money, num, shortDate, hideAmounts, setPref, categoryName } = usePrefs();
  const [data, reload] = useFocusData(loadHome);
  const [runRecurring, recordingRecurring] = useSingleFlight();
  const [entry, setEntry] = useState('');
  const [entryFocused, setEntryFocused] = useState(false);
  const [viewing, setViewing] = useState<Transaction | null>(null);

  useResetOnBlur(() => {
    setEntry('');
    setViewing(null);
  });

  function submit(text: string) {
    if (!text.trim()) return;
    haptic.tap();
    setEntry('');
    router.push({ pathname: '/add', params: { text: text.trim() } });
  }

  if (!data) return <Screen title={t('home.greeting')}>{null}</Screen>;

  async function recordDue(rule: RecurringRule) {
    // Same balance rules as a manual entry; the rule waits on Home until it can be recorded.
    const invalid = validateTransaction(
      { amount: rule.amount, type: rule.type, accountId: rule.account_id, toAccountId: rule.to_account_id },
      await listAccounts(db)
    );
    if (invalid) {
      haptic.warn();
      Dialog.alert(t('recurring.title'), txnErrorMessage(invalid, t, money));
      return;
    }
    await recordRecurring(db, rule, nextOccurrence(rule.next_date, rule.day, rule.calendar));
    await syncRecurringReminders(db, t, categoryName);
    haptic.success();
    reload();
  }

  async function skipDue(rule: RecurringRule) {
    haptic.select();
    await setRecurringNext(db, rule.id, nextOccurrence(rule.next_date, rule.day, rule.calendar));
    await syncRecurringReminders(db, t, categoryName);
    reload();
  }

  // Savings accounts are tracked in Settings but kept out of the spendable total, and card
  // debt is shown on its own card rather than subtracted from it.
  const spendable = data.accounts.filter((a) => !a.is_savings && a.kind !== 'card');
  const balance = spendable.reduce((sum, a) => sum + a.balance, 0);
  // Each card's bill due is split from what was spent since its statement (the next bill).
  const cardRows = data.cards;
  const dueSoon = cardRows.filter((c) => c.billDue > 0 && c.daysLeft !== null && c.daysLeft <= CARD_ALERT_DAYS);
  const categoryMap = new Map(data.categories.map((c) => [c.id, c]));
  const accountMap = new Map(data.accounts.map((a) => [a.id, a]));
  const hidden = hideAmounts === 'on';
  const isNew = data.recent.length === 0;
  const showBackupAlert = !isNew && (data.backupAge === null || data.backupAge >= BACKUP_ALERT_DAYS);
  const needsAttention =
    data.pendingSms > 0 ||
    dueSoon.length > 0 ||
    data.loanSummary.overdue > 0 ||
    showBackupAlert ||
    data.due.length > 0;

  const dayLabel = (iso: string) =>
    iso === data.today ? t('add.today') : iso === addDays(data.today, -1) ? t('add.yesterday') : shortDate(iso);

  const quickActions: { icon: IconId; label: string; color: string; href: Href }[] = [
    {
      icon: 'arrowUp',
      label: t('type.expense'),
      color: theme.expense,
      href: { pathname: '/add', params: { type: 'expense' } },
    },
    {
      icon: 'arrowDown',
      label: t('type.income'),
      color: theme.income,
      href: { pathname: '/add', params: { type: 'income' } },
    },
    {
      icon: 'transfer',
      label: t('type.transfer'),
      color: theme[ACCOUNT_KIND_COLOR.bank],
      href: { pathname: '/add', params: { type: 'transfer' } },
    },
    { icon: 'family', label: t('home.quickLoan'), color: theme.gold, href: '/loans/new' },
  ];

  return (
    <Screen
      title={t('home.greeting')}
      onRefresh={async () => {
        await moveQueuedSms(db);
        await reload();
      }}
      headerRight={<IconButton icon="tray" label={t('sms.open')} onPress={() => router.push('/inbox')} />}
      overlay={
        <>
          <Fab onPress={() => router.push('/add')} accessibilityLabel={t('add.title')} />
          <TransactionSheet
            txn={viewing}
            categories={categoryMap}
            accounts={accountMap}
            onClose={() => setViewing(null)}
          />
        </>
      }>
      <SummaryCard>
        <View style={styles.summaryTop}>
          <ThemedText type="label" style={[styles.flex, { color: theme.onSummaryMuted }]}>
            {t('home.available')}
          </ThemedText>
          <IconButton
            icon={hidden ? 'eyeSlash' : 'eye'}
            label={hidden ? t('home.showBalance') : t('home.hideBalance')}
            color={theme.onSummary}
            onPress={() => setPref('hideAmounts', hidden ? 'off' : 'on')}
          />
        </View>
        <Amount type="display" color={theme.onSummary}>
          {money(balance)}
        </Amount>
        <View style={[styles.summarySection, { borderTopColor: withAlpha(theme.onSummary, 0.14) }]}>
          <ThemedText type="label" style={{ color: theme.onSummaryMuted }}>
            {t('home.thisMonth')}
          </ThemedText>
          <View style={styles.flowRow}>
            <FlowStat icon="arrowDown" label={t('home.earned')} value={`+${money(data.totals.income)}`} />
            <FlowStat icon="arrowUp" label={t('home.spent')} value={`−${money(data.totals.expense)}`} />
          </View>
          {data.budget ? (
            <BudgetStatus {...data.budget} />
          ) : (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.navigate('/budgets')}
              style={({ pressed }) => [styles.budgetSetup, pressed && { opacity: 0.6 }]}>
              <Icon id="target" size={16} color={theme.onSummary} />
              <ThemedText type="bodyMedium" style={[styles.flex, { color: theme.onSummary }]}>
                {t('home.budgetSetup')}
              </ThemedText>
              <Icon id="chevronRight" size={14} color={theme.onSummaryMuted} />
            </Pressable>
          )}
        </View>
      </SummaryCard>

      <View style={styles.quickRow} accessibilityLabel={t('home.quickActions')}>
        {quickActions.map((action) => (
          <Pressable
            key={action.label}
            accessibilityRole="button"
            accessibilityLabel={action.label}
            onPress={() => {
              haptic.tap();
              router.push(action.href);
            }}
            style={({ pressed }) => [
              styles.quickAction,
              { backgroundColor: theme.surface, borderColor: theme.border },
              pressed && { opacity: 0.6 },
            ]}>
            <IconTile icon={action.icon} color={action.color} size={36} />
            <ThemedText type="label" numberOfLines={1}>
              {action.label}
            </ThemedText>
          </Pressable>
        ))}
      </View>

      <View
        style={[
          styles.smartInput,
          { backgroundColor: theme.surface, borderColor: entryFocused ? theme.brand : theme.border },
        ]}>
        <Icon id="sparkles" size={18} color={theme.gold} />
        <TextInput
          value={entry}
          onChangeText={setEntry}
          placeholder={t('home.placeholder')}
          placeholderTextColor={theme.textSecondary}
          returnKeyType="send"
          onFocus={() => setEntryFocused(true)}
          onBlur={() => setEntryFocused(false)}
          onSubmitEditing={() => submit(entry)}
          accessibilityLabel={t('home.smartTitle')}
          accessibilityHint={t('home.smartHint')}
          style={[styles.smartTextInput, { color: theme.text }]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('add.title')}
          accessibilityState={{ disabled: !entry.trim() }}
          onPress={() => submit(entry)}
          disabled={!entry.trim()}
          style={[styles.sendButton, { backgroundColor: entry.trim() ? theme.brand : theme.disabled }]}>
          <Icon id="send" size={18} color={theme.onBrand} weight="semibold" />
        </Pressable>
      </View>
      {/* Examples teach the smart entry; once there's history they're just clutter. */}
      {isNew && (
        <ChipRow>
          {EXAMPLES.map((example) => (
            <Chip key={example} label={example} selected={false} onPress={() => submit(example)} />
          ))}
        </ChipRow>
      )}

      {needsAttention && <SectionHeader title={t('home.attention')} />}
      {data.pendingSms > 0 && (
        <Alert
          icon="tray"
          color={theme.gold}
          text={
            data.pendingSms === 1
              ? t('inbox.bannerOne')
              : num(t('inbox.banner').replace('{count}', String(data.pendingSms)))
          }
          onPress={() => router.push('/inbox')}
        />
      )}
      {dueSoon.map(({ card, billDue, dueDate, daysLeft }) => (
        <Alert
          key={card.id}
          icon="card"
          color={theme.expense}
          text={(daysLeft! < 0 ? t('home.cardOverdue') : daysLeft === 0 ? t('home.cardDueToday') : t('home.cardDue'))
            .replace('{card}', card.name)
            .replace('{amount}', money(billDue))
            .replace('{date}', shortDate(dueDate!))}
          onPress={() => router.push({ pathname: '/cards/[id]', params: { id: String(card.id) } })}
        />
      ))}
      {data.loanSummary.overdue > 0 && (
        <Alert
          icon="family"
          color={theme.expense}
          text={`${t('loan.title')}: ${num(t('loan.overdue').replace('{count}', String(data.loanSummary.overdue)))}`}
          onPress={() => router.push('/loans')}
        />
      )}
      {showBackupAlert && (
        <Alert
          icon="upload"
          color={theme.info}
          text={
            data.backupAge === null
              ? t('backup.reminderNever')
              : num(t('backup.reminder').replace('{days}', String(data.backupAge)))
          }
          onPress={() => router.navigate('/settings')}
        />
      )}
      {data.due.length > 0 && (
        <Card>
          <View style={styles.rowCenter}>
            <ThemedText type="h4" style={styles.flex}>
              {t('recurring.due')}
            </ThemedText>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/recurring')}
              hitSlop={Space.sm}
              style={({ pressed }) => pressed && { opacity: 0.6 }}>
              <ThemedText type="bodyMedium" style={{ color: theme.brand }}>
                {t('recurring.manage')}
              </ThemedText>
            </Pressable>
          </View>
          {data.due.map((rule) => {
            const category = rule.category_id === null ? undefined : categoryMap.get(rule.category_id);
            const sign = rule.type === 'expense' ? '−' : rule.type === 'income' ? '+' : '';
            return (
              <View key={rule.id} style={styles.dueItem}>
                <View style={styles.rowCenter}>
                  <IconTile
                    icon={rule.type === 'transfer' ? 'transfer' : (category?.icon ?? 'repeat')}
                    color={rule.type === 'transfer' ? theme.info : theme.gold}
                  />
                  <View style={styles.flex}>
                    <ThemedText type="bodyMedium" numberOfLines={1}>
                      {recurringLabel(rule, categoryMap, t, categoryName)}
                    </ThemedText>
                    <ThemedText type="label" themeColor="textSecondary">
                      {t('recurring.dueOn').replace('{date}', shortDate(rule.next_date))}
                    </ThemedText>
                  </View>
                  <Amount
                    color={rule.type === 'expense' ? theme.expense : rule.type === 'income' ? theme.income : theme.text}>
                    {`${sign}${money(rule.amount)}`}
                  </Amount>
                </View>
                <View style={styles.dueActions}>
                  <View style={styles.flex}>
                    <Button
                      label={t('recurring.skip')}
                      variant="secondary"
                      onPress={() => runRecurring(() => skipDue(rule))}
                    />
                  </View>
                  <View style={styles.flex}>
                    <Button
                      label={t('recurring.record')}
                      icon="checkmark"
                      loading={recordingRecurring}
                      onPress={() => runRecurring(() => recordDue(rule))}
                    />
                  </View>
                </View>
              </View>
            );
          })}
        </Card>
      )}

      <SectionHeader
        title={t('home.recent')}
        action={isNew ? undefined : { label: t('home.seeAll'), onPress: () => router.navigate('/transactions') }}
      />
      <Card>
        {isNew ? (
          <EmptyState icon="tray" title={t('home.emptyTitle')} subtitle={t('home.emptySubtitle')} />
        ) : (
          groupByDay(data.recent).map((group) => (
            <View key={group.date} style={styles.dayGroup}>
              <ThemedText type="label" themeColor="textSecondary">
                {dayLabel(group.date)}
              </ThemedText>
              {group.txns.map((txn) => (
                <TransactionRow
                  key={txn.id}
                  txn={txn}
                  categories={categoryMap}
                  accounts={accountMap}
                  onPress={() => {
                    haptic.tap();
                    setViewing(txn);
                  }}
                />
              ))}
            </View>
          ))
        )}
      </Card>

      <SectionHeader title={t('home.debts')} />
      <Card style={styles.list}>
        {cardRows.map(({ card, owed, billDue, nextBill, dueDate }) => (
          <LinkRow
            key={card.id}
            icon={ACCOUNT_KIND_ICON.card}
            color={theme[ACCOUNT_KIND_COLOR.card]}
            title={card.name}
            subtitle={
              owed === 0
                ? t('card.paid')
                : billDue > 0
                  ? dueDate
                    ? t('card.dueAmountShort').replace('{amount}', money(billDue)).replace('{date}', shortDate(dueDate))
                    : t('card.noDue')
                  : t('card.nextShort').replace('{amount}', money(nextBill))
            }
            amount={money(owed)}
            amountColor={owed > 0 ? theme.expense : undefined}
            onPress={() => router.push({ pathname: '/cards/[id]', params: { id: String(card.id) } })}
          />
        ))}
        <LinkRow
          icon="family"
          color={theme.gold}
          title={t('loan.title')}
          subtitle={
            data.hasLoans
              ? `${t('loan.toReceive')} ${money(data.loanSummary.toReceive)} · ${t('loan.toPay')} ${money(data.loanSummary.toPay)}`
              : t('loan.cardEmpty')
          }
          onPress={() => router.push('/loans')}
        />
      </Card>
    </Screen>
  );
}

/** Tappable notice for something that needs attention today. */
function Alert({ icon, color, text, onPress }: { icon: IconId; color: string; text: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        haptic.tap();
        onPress();
      }}
      style={({ pressed }) => [styles.alert, { backgroundColor: withAlpha(color, 0.14) }, pressed && { opacity: 0.7 }]}>
      <Icon id={icon} size={18} color={color} />
      <ThemedText type="bodyMedium" style={styles.flex}>
        {text}
      </ThemedText>
      <Icon id="chevronRight" size={14} color={theme.textSecondary} />
    </Pressable>
  );
}

function LinkRow({
  icon,
  color,
  title,
  subtitle,
  amount,
  amountColor,
  onPress,
}: {
  icon: IconId;
  color: string;
  title: string;
  subtitle: string;
  amount?: string;
  amountColor?: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        haptic.tap();
        onPress();
      }}
      style={({ pressed }) => [styles.linkRow, pressed && { opacity: 0.6 }]}>
      <IconTile icon={icon} color={color} />
      <View style={styles.flex}>
        <ThemedText type="bodyMedium">{title}</ThemedText>
        <ThemedText type="label" themeColor="textSecondary">
          {subtitle}
        </ThemedText>
      </View>
      {amount !== undefined && <Amount color={amountColor}>{amount}</Amount>}
      <Icon id="chevronRight" size={14} color={theme.textSecondary} />
    </Pressable>
  );
}

function FlowStat({ icon, label, value }: { icon: 'arrowUp' | 'arrowDown'; label: string; value: string }) {
  const theme = useTheme();
  return (
    <View style={styles.flowStat}>
      <View style={[styles.flowIcon, { backgroundColor: withAlpha(theme.onSummary, 0.12) }]}>
        <Icon id={icon} size={14} color={theme.onSummary} weight="semibold" />
      </View>
      <View style={styles.flex}>
        <ThemedText type="label" style={{ color: theme.onSummaryMuted }}>
          {label}
        </ThemedText>
        <Amount color={theme.onSummary}>{value}</Amount>
      </View>
    </View>
  );
}

/** Month budget on the summary card; the wording, not just the bar color, says when it's over. */
function BudgetStatus({ limit, spent, daysLeft }: { limit: number; spent: number; daysLeft: number }) {
  const theme = useTheme();
  const { t, money, num } = usePrefs();
  const fraction = limit ? spent / limit : 0;
  const over = spent > limit;
  const remaining = limit - spent;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.navigate('/budgets')}
      style={({ pressed }) => [styles.budget, pressed && { opacity: 0.7 }]}>
      <View style={styles.rowCenter}>
        <ThemedText type="label" style={[styles.flex, { color: theme.onSummaryMuted }]}>
          {t('home.budgetUsed').replace('{spent}', money(spent)).replace('{limit}', money(limit))}
        </ThemedText>
        <ThemedText type="label" style={{ color: theme.onSummaryMuted }}>
          {num(daysLeft)} {t('budget.daysLeft')}
        </ThemedText>
      </View>
      <ProgressBar
        fraction={fraction}
        color={over || fraction >= WARN_AT ? theme.goldSoft : theme.onSummary}
        trackColor={withAlpha(theme.onSummary, 0.16)}
      />
      <View style={styles.rowCenter}>
        <ThemedText type="bodyMedium" style={[styles.flex, { color: over ? theme.goldSoft : theme.onSummary }]}>
          {over ? `${t('budget.over')} ${money(-remaining)}` : t('home.budgetLeft').replace('{amount}', money(remaining))}
        </ThemedText>
        {!over && daysLeft > 0 && (
          <ThemedText type="label" style={{ color: theme.onSummaryMuted }}>
            {num(
              t('home.budgetPerDay')
                .replace('{amount}', money(Math.floor(remaining / daysLeft / 100) * 100))
                .replace('{days}', String(daysLeft))
            )}
          </ThemedText>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  alert: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    minHeight: Size.button,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.sm,
    borderRadius: Radius.control,
    borderCurve: 'continuous',
  },
  rowCenter: { flexDirection: 'row', alignItems: 'center', gap: Space.md },
  summaryTop: { flexDirection: 'row', alignItems: 'center', marginRight: -Space.md, marginTop: -Space.sm },
  summarySection: {
    gap: Space.md,
    marginTop: Space.sm,
    paddingTop: Space.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  flowRow: { flexDirection: 'row', gap: Space.md },
  flowStat: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Space.sm },
  flowIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  budget: { gap: Space.sm, marginTop: Space.xs },
  budgetSetup: { flexDirection: 'row', alignItems: 'center', gap: Space.sm, minHeight: Size.touch },
  quickRow: { flexDirection: 'row', gap: Space.sm },
  quickAction: {
    flex: 1,
    alignItems: 'center',
    gap: Space.xs,
    paddingVertical: Space.md,
    paddingHorizontal: Space.xs,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.control,
    borderCurve: 'continuous',
  },
  smartInput: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    borderWidth: 1,
    borderRadius: Radius.control,
    paddingLeft: Space.lg,
    paddingRight: Space.xs,
    minHeight: Size.input,
    borderCurve: 'continuous',
  },
  smartTextInput: { ...Type.bodyLarge, flex: 1, paddingVertical: Space.md },
  sendButton: {
    width: Size.touch - 2,
    height: Size.touch - 2,
    borderRadius: Radius.control - 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: { gap: Space.xs },
  dayGroup: { gap: Space.xs },
  dueItem: { gap: Space.md },
  dueActions: { flexDirection: 'row', gap: Space.md },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: Space.md, minHeight: Size.touch },
});
