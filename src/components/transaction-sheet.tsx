import { router } from 'expo-router';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Amount, Button, IconButton, IconTile } from '@/components/ui';
import { Radius, Space } from '@/constants/theme';
import type { Account, Category, Transaction } from '@/db/repo';
import { useTheme } from '@/hooks/use-theme';
import { usePrefs } from '@/i18n/prefs';
import { categoryColor } from '@/lib/icons';

/**
 * Read-only details of one transaction, shown over Home. Changing or deleting
 * it happens in Activity, so a stray tap on Home can't alter anything.
 */
export function TransactionSheet({
  txn,
  categories,
  accounts,
  onClose,
}: {
  txn: Transaction | null;
  categories: Map<number, Category>;
  accounts: Map<number, Account>;
  onClose: () => void;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={txn !== null} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={onClose}
          style={[StyleSheet.absoluteFill, { backgroundColor: theme.overlay }]}
        />
        <View
          style={[
            styles.sheet,
            { backgroundColor: theme.surface, borderColor: theme.border, paddingBottom: insets.bottom + Space.lg },
          ]}>
          {txn && <Details txn={txn} categories={categories} accounts={accounts} onClose={onClose} />}
        </View>
      </View>
    </Modal>
  );
}

function Details({
  txn,
  categories,
  accounts,
  onClose,
}: {
  txn: Transaction;
  categories: Map<number, Category>;
  accounts: Map<number, Account>;
  onClose: () => void;
}) {
  const theme = useTheme();
  const { t, money, date, categoryName } = usePrefs();
  const category = txn.category_id != null ? categories.get(txn.category_id) : undefined;
  const account = accounts.get(txn.account_id)?.name ?? '?';
  const toAccount = txn.to_account_id != null ? (accounts.get(txn.to_account_id)?.name ?? '?') : '?';
  const isTransfer = txn.type === 'transfer';
  const sign = txn.type === 'expense' ? '−' : txn.type === 'income' ? '+' : '';
  const amountColor = txn.type === 'expense' ? theme.expense : txn.type === 'income' ? theme.income : theme.text;
  const title = txn.is_adjustment
    ? t('txn.adjustment')
    : isTransfer
      ? t('type.transfer')
      : category
        ? categoryName(category)
        : t(`type.${txn.type}`);

  const rows: [string, string][] = [
    [t('txn.kind'), txn.is_adjustment ? t('txn.adjustment') : t(`type.${txn.type}`)],
    [t('add.date'), date(txn.date)],
    ...(isTransfer
      ? ([
          [t('add.from'), account],
          [t('add.to'), toAccount],
        ] as [string, string][])
      : ([[t('txn.account'), account]] as [string, string][])),
    ...(txn.note ? ([[t('txn.noteLabel'), txn.note]] as [string, string][]) : []),
  ];

  return (
    <>
      <View style={styles.header}>
        <ThemedText type="h3" accessibilityRole="header" style={styles.flex}>
          {t('txn.details')}
        </ThemedText>
        <IconButton icon="close" label={t('add.close')} onPress={onClose} />
      </View>
      <View style={styles.hero}>
        <IconTile
          icon={txn.is_adjustment ? 'pencil' : isTransfer ? 'transfer' : (category?.icon ?? 'grid')}
          color={
            txn.is_adjustment
              ? theme.textSecondary
              : isTransfer
                ? theme.info
                : categoryColor(category?.grp ?? 'other', theme)
          }
          size={52}
        />
        <ThemedText type="bodyMedium" themeColor="textSecondary" numberOfLines={1}>
          {title}
        </ThemedText>
        <Amount type="display" color={amountColor}>{`${sign}${money(txn.amount)}`}</Amount>
      </View>
      <View style={[styles.rows, { borderColor: theme.border }]}>
        {rows.map(([label, value], i) => (
          <View
            key={label}
            style={[styles.row, i > 0 && { borderTopColor: theme.border, borderTopWidth: StyleSheet.hairlineWidth }]}>
            <ThemedText type="label" themeColor="textSecondary">
              {label}
            </ThemedText>
            <ThemedText style={styles.value}>{value}</ThemedText>
          </View>
        ))}
      </View>
      <ThemedText type="label" themeColor="textSecondary" style={styles.center}>
        {txn.is_adjustment ? t('txn.adjustmentHint') : t('txn.editInActivity')}
      </ThemedText>
      <Button
        label={t('txn.openActivity')}
        variant="secondary"
        icon="list"
        onPress={() => {
          onClose();
          router.navigate('/transactions');
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  root: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    borderTopLeftRadius: Radius.summary,
    borderTopRightRadius: Radius.summary,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Space.xl,
    paddingTop: Space.md,
    gap: Space.lg,
    borderCurve: 'continuous',
  },
  header: { flexDirection: 'row', alignItems: 'center', marginRight: -Space.md },
  hero: { alignItems: 'center', gap: Space.xs },
  rows: { borderWidth: 1, borderRadius: Radius.card, paddingHorizontal: Space.lg, borderCurve: 'continuous' },
  row: { flexDirection: 'row', alignItems: 'center', gap: Space.lg, paddingVertical: Space.md },
  value: { flex: 1, textAlign: 'right' },
  center: { textAlign: 'center' },
});
