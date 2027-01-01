import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { TransactionRow } from '@/components/transaction-row';
import {
  Amount,
  Button,
  Card,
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
  cardStatuses,
  listAccounts,
  listAccountTransactions,
  listCategories,
  renameAccount,
  updateCardSettings,
} from '@/db/repo';
import { useFocusData } from '@/hooks/use-focus-data';
import { useTheme } from '@/hooks/use-theme';
import { usePrefs } from '@/i18n/prefs';
import { availableCredit, positiveOrNull } from '@/lib/cards';
import { toISODate } from '@/lib/dates';
import { haptic } from '@/lib/haptics';
import { formatAmount, parseAmountInput, sanitizeAmountInput, toLatinDigits } from '@/lib/money';
import { ensureNotificationPermission, syncCardReminders } from '@/lib/reminders';

function parseDay(text: string): number | null | 'invalid' {
  if (!text.trim()) return null;
  const day = Number(toLatinDigits(text));
  return Number.isInteger(day) && day >= 1 && day <= 31 ? day : 'invalid';
}

export default function CardScreen() {
  const db = useSQLiteContext();
  const theme = useTheme();
  const { t, money, num, date, shortDate } = usePrefs();
  const id = Number(useLocalSearchParams<{ id: string }>().id);

  const load = useCallback(
    async (db: SQLiteDatabase) => {
      const [accounts, categories, txns] = await Promise.all([
        listAccounts(db),
        listCategories(db, { includeRemoved: true }),
        listAccountTransactions(db, id, 30),
      ]);
      const card = accounts.find((a) => a.id === id) ?? null;
      const status = card ? (await cardStatuses(db, [card], toISODate(new Date())))[0] : null;
      return {
        card,
        status,
        txns,
        accounts: new Map(accounts.map((a) => [a.id, a])),
        categories: new Map(categories.map((c) => [c.id, c])),
      };
    },
    [id]
  );
  const [data, reload] = useFocusData(load);
  const [editing, setEditing] = useState(false);
  const [nameText, setNameText] = useState('');
  const [limitText, setLimitText] = useState('');
  const [dueText, setDueText] = useState('');
  const [statementText, setStatementText] = useState('');
  const [message, setMessage] = useState<{ tone: 'danger' | 'info'; text: string } | null>(null);

  if (!data) return null;
  const { card } = data;
  if (!card) return null;

  const status = data.status;
  if (!status) return null;
  const { owed, billDue, nextBill, lastStatement, cycle, dueDate, daysLeft } = status;
  const available = availableCredit(card.credit_limit, card.balance);
  const dueSoon = billDue > 0 && daysLeft !== null && daysLeft <= 3;
  // What to say about the bill that is due: paid, no due day, overdue, due today, or due in some days.
  const billLine =
    billDue === 0
      ? t(cycle ? 'card.billPaid' : 'card.paid')
      : dueDate === null || daysLeft === null
        ? t('card.noDue')
        : daysLeft < 0
          ? t('card.overdue').replace('{date}', date(dueDate))
          : daysLeft === 0
            ? t('card.dueToday')
            : num(t('card.dueIn').replace('{date}', date(dueDate)).replace('{days}', String(daysLeft)));

  function startEditing() {
    if (!card) return;
    haptic.select();
    setNameText(card.name);
    setLimitText(card.credit_limit ? formatAmount(card.credit_limit, { symbol: false }) : '');
    setDueText(card.due_day ? String(card.due_day) : '');
    setStatementText(card.statement_day ? String(card.statement_day) : '');
    setMessage(null);
    setEditing(true);
  }

  async function saveSettings() {
    if (!card) return;
    if (!nameText.trim()) {
      haptic.warn();
      setMessage({ tone: 'danger', text: t('account.nameEmpty') });
      return;
    }
    const dueDay = parseDay(dueText);
    const statementDay = parseDay(statementText);
    if (dueDay === 'invalid' || statementDay === 'invalid') {
      haptic.warn();
      setMessage({ tone: 'danger', text: t('card.badDay') });
      return;
    }
    if (nameText.trim() !== card.name) await renameAccount(db, id, nameText);
    await updateCardSettings(db, id, {
      creditLimit: positiveOrNull(parseAmountInput(limitText)),
      dueDay,
      statementDay,
    });
    if (dueDay !== null) await ensureNotificationPermission();
    await syncCardReminders(db, t);
    haptic.success();
    setEditing(false);
    setMessage({ tone: 'info', text: t('card.saved') });
    reload();
  }

  return (
    <Screen
      eyebrow={t('card.eyebrow')}
      title={card.name}
      headerLeft={<IconButton icon="chevronLeft" label={t('add.close')} onPress={() => router.back()} />}>
      <SummaryCard>
        <ThemedText type="label" style={{ color: theme.onSummaryMuted }}>
          {t('card.owed')}
        </ThemedText>
        <Amount type="display" color={theme.onSummary}>
          {money(owed)}
        </Amount>
        {card.credit_limit !== null && available !== null ? (
          <>
            <ProgressBar fraction={owed / card.credit_limit} color={theme.gold} />
            <ThemedText type="label" style={{ color: theme.onSummaryMuted }}>
              {t('card.available').replace('{amount}', money(available)).replace('{limit}', money(card.credit_limit))}
            </ThemedText>
          </>
        ) : (
          <ThemedText type="label" style={{ color: theme.onSummaryMuted }}>
            {t('card.noLimit')}
          </ThemedText>
        )}
      </SummaryCard>

      <Card>
        {cycle && lastStatement ? (
          <>
            <View style={styles.row}>
              <View style={styles.flex}>
                <ThemedText type="bodyMedium">{t('card.billDue')}</ThemedText>
                <ThemedText type="label" themeColor="textSecondary">
                  {t('card.billFrom').replace('{date}', shortDate(lastStatement))}
                </ThemedText>
                <ThemedText type="label" style={{ color: dueSoon ? theme.expense : theme.textSecondary }}>
                  {billLine}
                </ThemedText>
              </View>
              <Amount color={billDue > 0 ? theme.expense : undefined}>{money(billDue)}</Amount>
            </View>
            <View style={styles.row}>
              <View style={styles.flex}>
                <ThemedText type="bodyMedium">{t('card.nextBill')}</ThemedText>
                <ThemedText type="label" themeColor="textSecondary">
                  {t('card.statementRange')
                    .replace('{start}', shortDate(cycle.start))
                    .replace('{end}', shortDate(cycle.end))}
                </ThemedText>
              </View>
              <Amount>{money(nextBill)}</Amount>
            </View>
          </>
        ) : (
          <>
            <ThemedText type="bodyMedium" style={dueSoon ? { color: theme.expense } : undefined}>
              {billLine}
            </ThemedText>
            <ThemedText type="label" themeColor="textSecondary">
              {t('card.statementHint')}
            </ThemedText>
          </>
        )}
        <Button
          label={t('card.payBill')}
          icon="send"
          disabled={owed === 0}
          onPress={() =>
            router.push({
              pathname: '/add',
              params: { payCard: String(card.id), payAmount: String(billDue > 0 ? billDue : owed) },
            })
          }
        />
        <ThemedText type="label" themeColor="textSecondary">
          {t('card.howTo')}
        </ThemedText>
      </Card>

      {message && <Notice tone={message.tone} message={message.text} />}

      <SectionHeader
        title={t('card.settings')}
        action={editing ? undefined : { label: t('card.edit'), onPress: startEditing }}
      />
      <Card>
        {editing ? (
          <View style={styles.form}>
            <Input
              value={nameText}
              onChangeText={setNameText}
              placeholder={t('account.name')}
              accessibilityLabel={t('account.name')}
            />
            <Input
              value={limitText}
              onChangeText={(v) => setLimitText(sanitizeAmountInput(v))}
              placeholder={t('card.limit')}
              accessibilityLabel={t('card.limit')}
              keyboardType="decimal-pad"
            />
            <Input
              value={dueText}
              onChangeText={(v) => setDueText(v.replace(/[^0-9०-९]/g, '').slice(0, 2))}
              placeholder={t('card.dueDay')}
              accessibilityLabel={t('card.dueDay')}
              keyboardType="number-pad"
            />
            <Input
              value={statementText}
              onChangeText={(v) => setStatementText(v.replace(/[^0-9०-९]/g, '').slice(0, 2))}
              placeholder={t('card.statementDay')}
              accessibilityLabel={t('card.statementDay')}
              keyboardType="number-pad"
            />
            <View style={styles.row}>
              <View style={styles.flex}>
                <Button label={t('add.cancel')} variant="secondary" onPress={() => setEditing(false)} />
              </View>
              <View style={styles.flex}>
                <Button label={t('card.save')} icon="checkmark" onPress={saveSettings} />
              </View>
            </View>
          </View>
        ) : (
          <>
            <Detail label={t('card.limit')} value={card.credit_limit ? money(card.credit_limit) : '—'} />
            <Detail label={t('card.dueDay')} value={card.due_day ? num(String(card.due_day)) : '—'} />
            <Detail label={t('card.statementDay')} value={card.statement_day ? num(String(card.statement_day)) : '—'} />
          </>
        )}
      </Card>

      <SectionHeader title={t('card.recent')} />
      <Card style={styles.list}>
        {data.txns.length === 0 && <ThemedText themeColor="textSecondary">{t('card.noActivity')}</ThemedText>}
        {data.txns.map((txn) => (
          <TransactionRow
            key={txn.id}
            txn={txn}
            categories={data.categories}
            accounts={data.accounts}
            showDate
            onPress={() => router.push({ pathname: '/add', params: { edit: String(txn.id) } })}
          />
        ))}
      </Card>
    </Screen>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detail}>
      <ThemedText themeColor="textSecondary" style={styles.flex}>
        {label}
      </ThemedText>
      <ThemedText type="bodyMedium">{value}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Space.md },
  form: { gap: Space.md },
  detail: { flexDirection: 'row', alignItems: 'center', gap: Space.md, minHeight: Size.touch },
  list: { gap: Space.xs },
});
