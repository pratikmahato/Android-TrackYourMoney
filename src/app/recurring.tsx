import { router } from 'expo-router';
import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { Alert, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Amount, Card, EmptyState, IconButton, IconTile, Screen } from '@/components/ui';
import { Size, Space } from '@/constants/theme';
import { deleteRecurring, listCategories, listRecurring, type RecurringRule } from '@/db/repo';
import { useFocusData } from '@/hooks/use-focus-data';
import { useTheme } from '@/hooks/use-theme';
import { usePrefs } from '@/i18n/prefs';
import { haptic } from '@/lib/haptics';
import { categoryColor } from '@/lib/icons';
import { recurringLabel, syncRecurringReminders } from '@/lib/reminders';

async function load(db: SQLiteDatabase) {
  const [rules, categories] = await Promise.all([listRecurring(db), listCategories(db, { includeRemoved: true })]);
  return { rules, categories: new Map(categories.map((c) => [c.id, c])) };
}

export default function RecurringScreen() {
  const db = useSQLiteContext();
  const theme = useTheme();
  const { t, money, num, shortDate, categoryName } = usePrefs();
  const [data, reload] = useFocusData(load);

  function confirmStop(rule: RecurringRule) {
    haptic.warn();
    Alert.alert(t('recurring.deleteTitle'), t('recurring.deleteBody'), [
      { text: t('add.cancel'), style: 'cancel' },
      {
        text: t('recurring.stop'),
        style: 'destructive',
        onPress: async () => {
          await deleteRecurring(db, rule.id);
          await syncRecurringReminders(db, t, categoryName);
          haptic.success();
          reload();
        },
      },
    ]);
  }

  return (
    <Screen
      title={t('recurring.title')}
      headerLeft={<IconButton icon="chevronLeft" label={t('add.close')} onPress={() => router.back()} />}>
      {data && data.rules.length === 0 && (
        <Card>
          <EmptyState icon="repeat" title={t('recurring.empty')} subtitle={t('recurring.emptyHint')} />
        </Card>
      )}
      {data && data.rules.length > 0 && (
        <Card>
          {data.rules.map((rule) => {
            const category = rule.category_id === null ? undefined : data.categories.get(rule.category_id);
            const sign = rule.type === 'expense' ? '−' : rule.type === 'income' ? '+' : '';
            const color =
              rule.type === 'expense' ? theme.expense : rule.type === 'income' ? theme.income : theme.text;
            return (
              <View key={rule.id} style={styles.row}>
                <IconTile
                  icon={rule.type === 'transfer' ? 'transfer' : (category?.icon ?? 'repeat')}
                  color={rule.type === 'transfer' ? theme.info : categoryColor(category?.grp ?? 'other', theme)}
                />
                <View style={styles.flex}>
                  <ThemedText type="bodyMedium" numberOfLines={1}>
                    {recurringLabel(rule, data.categories, t, categoryName)}
                  </ThemedText>
                  <ThemedText type="label" themeColor="textSecondary" numberOfLines={2}>
                    {num(t('recurring.monthlyOn').replace('{day}', String(rule.day)))} ·{' '}
                    {t('recurring.next').replace('{date}', shortDate(rule.next_date))}
                  </ThemedText>
                </View>
                <Amount color={color}>{`${sign}${money(rule.amount)}`}</Amount>
                <IconButton
                  icon="trash"
                  label={t('recurring.stop')}
                  color={theme.textSecondary}
                  onPress={() => confirmStop(rule)}
                />
              </View>
            );
          })}
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Space.md, minHeight: Size.button },
});
