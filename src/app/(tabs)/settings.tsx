import { reloadAppAsync } from 'expo';
import Constants from 'expo-constants';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { router } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { useEffect, useState, type ReactNode } from 'react';
import { Alert, Platform, Pressable, Share, StyleSheet, View } from 'react-native';

import { confirmOwner, hasScreenLock } from '@/components/app-lock';
import { CategoryManager } from '@/components/category-manager';
import { SmsSettings } from '@/components/sms-settings';
import { ThemedText } from '@/components/themed-text';
import {
  Amount,
  Button,
  Card,
  CheckRow,
  Chip,
  ChipRow,
  Icon,
  IconButton,
  IconTile,
  Input,
  Notice,
  Screen,
  SectionHeader,
  Segmented,
  TextButton,
  UndoBar,
} from '@/components/ui';
import { Size, Space } from '@/constants/theme';
import { exportBackup, LAST_BACKUP_SETTING, restoreBackup } from '@/db/backup';
import {
  addAccount,
  getSettings,
  listAccounts,
  listRecurring,
  renameAccount,
  setAccountBalance,
  setAccountSavings,
  setCategoryRemoved,
  setSetting,
  type Account,
  type Category,
} from '@/db/repo';
import { useFocusData } from '@/hooks/use-focus-data';
import { useSingleFlight } from '@/hooks/use-single-flight';
import { useResetOnBlur } from '@/hooks/use-reset-on-blur';
import { useTheme } from '@/hooks/use-theme';
import { usePrefs } from '@/i18n/prefs';
import { haptic } from '@/lib/haptics';
import { ACCOUNT_KIND_COLOR, ACCOUNT_KIND_ICON, type IconId } from '@/lib/icons';
import { parseAmountInput, sanitizeAmountInput, toLatinDigits } from '@/lib/money';
import { eraseAllData, SCHEMA_VERSION } from '@/db/migrations';
import { backupFileName, parseBackup } from '@/lib/backup';
import { toISODate } from '@/lib/dates';
import {
  cancelAllReminders,
  ensureNotificationPermission,
  syncCardReminders,
  syncInboxReminder,
  syncRecurringReminders,
} from '@/lib/reminders';
import { cardOwed, positiveOrNull } from '@/lib/cards';

// Cash is a single built-in account; new accounts are wallets, banks or cards.
const ACCOUNT_KINDS: Account['kind'][] = ['wallet', 'bank', 'card'];
const UNDO_MS = 5000;
const APP_VERSION = Constants.expoConfig?.version ?? '';

async function loadExtras(db: SQLiteDatabase) {
  const [settings, recurring] = await Promise.all([getSettings(db), listRecurring(db)]);
  return { lastBackup: settings[LAST_BACKUP_SETTING] ?? null, recurringCount: recurring.length };
}

export default function SettingsScreen() {
  const db = useSQLiteContext();
  const theme = useTheme();
  const { t, money, num, date, lang, calendar, numerals, theme: themeMode, appLock, setPref, categoryName } = usePrefs();
  const [accounts, reload] = useFocusData(listAccounts);
  const [extras, reloadExtras] = useFocusData(loadExtras);
  const [runBackup, backingUp] = useSingleFlight();
  const [adding, setAdding] = useState(false);
  // Correcting an account's balance: which account, and the balance typed so far.
  const [balanceFor, setBalanceFor] = useState<number | null>(null);
  const [balanceText, setBalanceText] = useState('');
  const [accountNameText, setAccountNameText] = useState('');
  const [accountError, setAccountError] = useState<string | null>(null);
  const [runCreate, creating] = useSingleFlight();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<Account['kind']>('wallet');
  const [opening, setOpening] = useState('');
  const [isSavings, setIsSavings] = useState(false);
  const [limitText, setLimitText] = useState('');
  const [dueText, setDueText] = useState('');
  const [removedCategory, setRemovedCategory] = useState<Category | null>(null);
  const [categoriesVersion, setCategoriesVersion] = useState(0);

  useEffect(() => {
    if (!removedCategory) return;
    const timer = setTimeout(() => setRemovedCategory(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [removedCategory]);

  async function undoRemoveCategory() {
    if (!removedCategory) return;
    await setCategoryRemoved(db, removedCategory.id, false);
    haptic.success();
    setRemovedCategory(null);
    setCategoriesVersion((v) => v + 1);
  }

  useResetOnBlur(() => {
    setAdding(false);
    setName('');
    setKind('wallet');
    setOpening('');
    setIsSavings(false);
    setLimitText('');
    setDueText('');
    setAccountError(null);
  });

  async function createAccount() {
    if (!name.trim()) return;
    // Account names are unique in the database; say so instead of failing silently.
    const taken = (accounts ?? []).some((a) => a.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase());
    if (taken) {
      haptic.warn();
      setAccountError(t('settings.accountExists'));
      return;
    }
    const amount = opening.trim() ? (parseAmountInput(opening) ?? 0) : 0;
    const isCard = kind === 'card';
    const dueDay = Number(toLatinDigits(dueText));
    await addAccount(
      db,
      name,
      kind,
      // A card's opening figure is what you already owe, so its balance starts negative.
      isCard ? -amount : amount,
      !isCard && isSavings,
      {
        creditLimit: isCard ? positiveOrNull(parseAmountInput(limitText)) : null,
        statementDay: null,
        dueDay: isCard && dueDay >= 1 && dueDay <= 31 ? dueDay : null,
      }
    );
    if (isCard && dueDay >= 1 && dueDay <= 31) {
      await ensureNotificationPermission();
      await syncCardReminders(db, t);
    }
    haptic.success();
    setName('');
    setOpening('');
    setIsSavings(false);
    setLimitText('');
    setDueText('');
    setAdding(false);
    reload();
  }

  function confirmErase() {
    haptic.warn();
    Alert.alert(t('settings.eraseTitle'), t('settings.eraseBody'), [
      { text: t('settings.cancel'), style: 'cancel' },
      {
        text: t('settings.eraseConfirm'),
        style: 'destructive',
        onPress: async () => {
          await eraseAllData(db);
          await cancelAllReminders();
          haptic.success();
          setAdding(false);
          setCategoriesVersion((v) => v + 1);
          reload();
          router.navigate('/');
        },
      },
    ]);
  }

  /** Opens the share sheet; resolves true only when the file was actually saved or sent. */
  async function shareBackupFile(uri: string): Promise<boolean> {
    if (Platform.OS === 'ios') {
      // iOS reports whether an action completed: closing the sheet, or backing out of
      // "Save to Files", comes back as dismissed.
      const result = await Share.share({ url: uri });
      return result.action === Share.sharedAction;
    }
    // Android's share sheet doesn't say what happened, so ask.
    await Sharing.shareAsync(uri, { mimeType: 'application/json', dialogTitle: t('backup.title') });
    return new Promise((resolve) =>
      Alert.alert(t('backup.title'), t('backup.savedQuestion'), [
        { text: t('backup.savedNo'), style: 'cancel', onPress: () => resolve(false) },
        { text: t('backup.savedYes'), onPress: () => resolve(true) },
      ], { cancelable: true, onDismiss: () => resolve(false) })
    );
  }

  async function backUp() {
    try {
      const today = toISODate(new Date());
      const file = new File(Paths.cache, backupFileName(today));
      file.create({ overwrite: true });
      file.write(JSON.stringify(await exportBackup(db)));
      if (!(await shareBackupFile(file.uri))) return;
      await setSetting(db, LAST_BACKUP_SETTING, today);
      haptic.success();
      reloadExtras();
    } catch {
      haptic.warn();
      Alert.alert(t('backup.title'), t('backup.failed'));
    }
  }

  async function pickBackup() {
    // Any file type: backups sent over chat apps can lose their .json type; the contents are checked instead.
    const picked = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
    if (picked.canceled || !picked.assets[0]) return;
    let text: string;
    try {
      text = await new File(picked.assets[0].uri).text();
    } catch {
      Alert.alert(t('backup.title'), t('backup.invalid'));
      return;
    }
    const parsed = parseBackup(text, SCHEMA_VERSION);
    if (!parsed.ok) {
      haptic.warn();
      Alert.alert(t('backup.title'), parsed.error === 'newer' ? t('backup.newer') : t('backup.invalid'));
      return;
    }
    const { backup } = parsed;
    haptic.warn();
    Alert.alert(
      t('backup.confirmTitle'),
      num(
        t('backup.confirmBody')
          .replace('{date}', date(toISODate(new Date(backup.createdAt))))
          .replace('{count}', String(backup.tables.transactions?.length ?? 0))
      ),
      [
        { text: t('settings.cancel'), style: 'cancel' },
        {
          text: t('backup.confirm'),
          style: 'destructive',
          onPress: async () => {
            try {
              await restoreBackup(db, backup);
            } catch {
              Alert.alert(t('backup.title'), t('backup.failed'));
              return;
            }
            // Reminders follow the restored data; then reload so every screen and preference reads it fresh.
            await cancelAllReminders();
            await syncCardReminders(db, t);
            await syncInboxReminder(db, t);
            await syncRecurringReminders(db, t, categoryName);
            await reloadAppAsync();
          },
        },
      ]
    );
  }

  function editBalance(account: Account) {
    haptic.select();
    if (balanceFor === account.id) {
      setBalanceFor(null);
      return;
    }
    setBalanceFor(account.id);
    setAccountNameText(account.name);
    setBalanceText(account.balance > 0 ? String(account.balance / 100) : '');
  }

  // A balance can be 0, which parseAmountInput (for transaction amounts) rejects.
  const balanceAmount = /^0+(\.0*)?$/.test(toLatinDigits(balanceText).trim()) ? 0 : parseAmountInput(balanceText);

  // The form renames the account and corrects its balance; either can change on its own.
  const editedAccount = balanceFor === null ? undefined : accounts?.find((a) => a.id === balanceFor);
  const nameChanged = !!editedAccount && accountNameText.trim() !== editedAccount.name;
  const canSaveAccount = !!accountNameText.trim() && (balanceAmount !== null || nameChanged);

  async function saveBalance() {
    const amount = balanceAmount;
    if (balanceFor === null || !canSaveAccount) return;
    if (nameChanged) await renameAccount(db, balanceFor, accountNameText);
    if (amount !== null) await setAccountBalance(db, balanceFor, amount, toISODate(new Date()));
    haptic.success();
    setBalanceFor(null);
    reload();
  }

  // Turning App lock on or off asks for the fingerprint, face or PIN first, so someone else can't
  // switch it off, and so it's never turned on for a phone that can't unlock it.
  async function changeAppLock(value: 'on' | 'off') {
    if (value === appLock) return;
    if (value === 'on' && !(await hasScreenLock())) {
      Alert.alert(t('settings.appLock'), t('lock.noScreenLock'));
      return;
    }
    if (!(await confirmOwner(t('lock.confirm'), t('add.cancel')))) return;
    haptic.success();
    setPref('appLock', value);
  }

  async function toggleSavings(account: Account) {
    haptic.select();
    await setAccountSavings(db, account.id, !account.is_savings);
    reload();
  }

  return (
    <Screen
      title={t('tab.settings')}
      overlay={
        removedCategory && (
          <UndoBar
            message={t('settings.categoryRemoved')}
            actionLabel={t('txn.undo')}
            onAction={undoRemoveCategory}
          />
        )
      }>
      <SectionHeader title={t('settings.preferences')} />
      <Card>
        <PreferenceRow icon="theme" label={t('settings.theme')}>
          <Segmented
            accessibilityLabel={t('settings.theme')}
            options={[
              { value: 'system', label: t('settings.themeSystem') },
              { value: 'light', label: t('settings.themeLight') },
              { value: 'dark', label: t('settings.themeDark') },
            ]}
            value={themeMode}
            onChange={(v) => setPref('theme', v)}
          />
        </PreferenceRow>
        <PreferenceRow icon="globe" label={t('settings.language')}>
          <Segmented
            accessibilityLabel={t('settings.language')}
            options={[
              { value: 'en', label: 'English' },
              { value: 'ne', label: 'नेपाली' },
            ]}
            value={lang}
            onChange={(v) => setPref('lang', v)}
          />
        </PreferenceRow>
        <PreferenceRow icon="calendar" label={t('settings.calendar')} hint={t('settings.calendarHint')}>
          <Segmented
            accessibilityLabel={t('settings.calendar')}
            options={[
              { value: 'BS', label: lang === 'ne' ? 'बि.सं.' : 'BS' },
              { value: 'AD', label: lang === 'ne' ? 'ई.सं.' : 'AD' },
            ]}
            value={calendar}
            onChange={(v) => setPref('calendar', v)}
          />
        </PreferenceRow>
        <PreferenceRow icon="number" label={t('settings.numerals')}>
          <Segmented
            accessibilityLabel={t('settings.numerals')}
            options={[
              { value: 'latin', label: '123' },
              { value: 'devanagari', label: '१२३' },
            ]}
            value={numerals}
            onChange={(v) => setPref('numerals', v)}
          />
        </PreferenceRow>
        <PreferenceRow icon="lock" label={t('settings.appLock')} hint={t('settings.appLockHint')}>
          <Segmented
            accessibilityLabel={t('settings.appLock')}
            options={[
              { value: 'off', label: t('settings.appLockOff') },
              { value: 'on', label: t('settings.appLockOn') },
            ]}
            value={appLock}
            onChange={changeAppLock}
          />
        </PreferenceRow>
      </Card>

      <SectionHeader
        title={t('settings.accounts')}
        action={adding ? undefined : { label: t('settings.addAccount'), onPress: () => setAdding(true) }}
      />
      <Card>
        {accounts?.map((a) =>
          a.kind === 'card' ? (
            <Pressable
              key={a.id}
              accessibilityRole="button"
              onPress={() => {
                haptic.tap();
                router.push({ pathname: '/cards/[id]', params: { id: String(a.id) } });
              }}
              style={({ pressed }) => [styles.accountRow, pressed && { opacity: 0.6 }]}>
              <IconTile icon={ACCOUNT_KIND_ICON.card} color={theme[ACCOUNT_KIND_COLOR.card]} />
              <View style={styles.flex}>
                <ThemedText type="bodyMedium">{a.name}</ThemedText>
                <ThemedText type="label" themeColor="textSecondary">
                  {a.credit_limit ? t('card.limitShort').replace('{amount}', money(a.credit_limit)) : t('account.card')}
                </ThemedText>
              </View>
              <Amount color={cardOwed(a.balance) > 0 ? theme.expense : undefined}>
                {t('card.owedShort').replace('{amount}', money(cardOwed(a.balance)))}
              </Amount>
              <Icon id="chevronRight" size={14} color={theme.textSecondary} />
            </Pressable>
          ) : (
          <View key={a.id}>
          <Pressable
            accessibilityRole="button"
            accessibilityHint={t('settings.setBalanceHint')}
            onPress={() => editBalance(a)}
            style={({ pressed }) => [styles.accountRow, pressed && { opacity: 0.6 }]}>
            <IconTile icon={ACCOUNT_KIND_ICON[a.kind]} color={theme[ACCOUNT_KIND_COLOR[a.kind]]} />
            <View style={styles.flex}>
              <ThemedText type="bodyMedium">{a.name}</ThemedText>
              <ThemedText type="label" themeColor="textSecondary">
                {a.is_savings ? t('settings.savingsLabel') : t(`account.${a.kind}`)}
              </ThemedText>
            </View>
            <Amount color={a.balance < 0 ? theme.expense : undefined}>
              {`${a.balance < 0 ? '−' : ''}${money(Math.abs(a.balance))}`}
            </Amount>
            <IconButton
              icon={a.is_savings ? 'eyeSlash' : 'eye'}
              label={(a.is_savings ? t('settings.unmarkSavings') : t('settings.markSavings')).replace('{name}', a.name)}
              color={a.is_savings ? theme.gold : theme.textSecondary}
              onPress={() => toggleSavings(a)}
            />
          </Pressable>
          {balanceFor === a.id && (
            <View style={styles.balanceForm}>
              <Input
                value={accountNameText}
                onChangeText={setAccountNameText}
                placeholder={t('account.name')}
                accessibilityLabel={t('account.name')}
              />
              <ThemedText type="label" themeColor="textSecondary">
                {t('settings.setBalanceLabel').replace('{name}', a.name)}
              </ThemedText>
              <Input
                value={balanceText}
                onChangeText={(value) => setBalanceText(sanitizeAmountInput(value))}
                placeholder={t('settings.balanceNow')}
                accessibilityLabel={t('settings.balanceNow')}
                keyboardType="decimal-pad"
              />
              <View style={styles.formActions}>
                <TextButton label={t('settings.cancel')} color={theme.textSecondary} onPress={() => setBalanceFor(null)} />
                <View style={styles.flex}>
                  <Button
                    label={t('settings.saveAccount')}
                    icon="checkmark"
                    disabled={!canSaveAccount}
                    onPress={saveBalance}
                  />
                </View>
              </View>
            </View>
          )}
          </View>
          )
        )}

        {adding ? (
          <View style={[styles.addForm, { borderTopColor: theme.border }]}>
            <Input
              value={name}
              onChangeText={(value) => {
                setName(value);
                setAccountError(null);
              }}
              placeholder={t('settings.accountName')}
              accessibilityLabel={t('settings.accountName')}
              autoFocus
            />
            <ChipRow>
              {ACCOUNT_KINDS.map((k) => (
                <Chip
                  key={k}
                  label={t(`account.${k}`)}
                  icon={ACCOUNT_KIND_ICON[k]}
                  selected={kind === k}
                  onPress={() => setKind(k)}
                />
              ))}
            </ChipRow>
            <Input
              value={opening}
              onChangeText={(value) => setOpening(sanitizeAmountInput(value))}
              placeholder={kind === 'card' ? t('card.owedNow') : t('settings.openingBalance')}
              accessibilityLabel={kind === 'card' ? t('card.owedNow') : t('settings.openingBalance')}
              keyboardType="decimal-pad"
            />
            {kind === 'card' && (
              <>
                <Input
                  value={limitText}
                  onChangeText={(value) => setLimitText(sanitizeAmountInput(value))}
                  placeholder={t('card.limit')}
                  accessibilityLabel={t('card.limit')}
                  keyboardType="decimal-pad"
                />
                <Input
                  value={dueText}
                  onChangeText={(value) => setDueText(value.replace(/[^0-9०-९]/g, '').slice(0, 2))}
                  placeholder={t('card.dueDay')}
                  accessibilityLabel={t('card.dueDay')}
                  keyboardType="number-pad"
                />
              </>
            )}
            {kind !== 'card' && (
              <CheckRow
                checked={isSavings}
                onChange={setIsSavings}
                label={t('settings.savingsAccount')}
                hint={t('settings.savingsHint')}
              />
            )}
            {accountError && <Notice tone="danger" message={accountError} />}
            <View style={styles.formActions}>
              <TextButton label={t('settings.cancel')} color={theme.textSecondary} onPress={() => setAdding(false)} />
              <View style={styles.flex}>
                <Button
                  label={t('settings.create')}
                  icon="plus"
                  disabled={!name.trim()}
                  loading={creating}
                  onPress={() => runCreate(createAccount)}
                />
              </View>
            </View>
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              haptic.select();
              setAdding(true);
            }}
            style={({ pressed }) => [styles.addRow, { borderTopColor: theme.border }, pressed && { opacity: 0.6 }]}>
            <Icon id="plus" size={16} color={theme.brand} weight="semibold" />
            <ThemedText type="button" style={{ color: theme.brand, fontSize: 15 }}>
              {t('settings.addAccount')}
            </ThemedText>
          </Pressable>
        )}
      </Card>

      <CategoryManager onRemoved={setRemovedCategory} version={categoriesVersion} />

      <SmsSettings />

      <SectionHeader title={t('recurring.title')} />
      <Card>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            haptic.tap();
            router.push('/recurring');
          }}
          style={({ pressed }) => [styles.accountRow, pressed && { opacity: 0.6 }]}>
          <IconTile icon="repeat" color={theme.gold} />
          <View style={styles.flex}>
            <ThemedText type="bodyMedium">{t('recurring.title')}</ThemedText>
            <ThemedText type="label" themeColor="textSecondary">
              {extras && extras.recurringCount > 0
                ? num(t('recurring.count').replace('{count}', String(extras.recurringCount)))
                : t('recurring.empty')}
            </ThemedText>
          </View>
          <Icon id="chevronRight" size={14} color={theme.textSecondary} />
        </Pressable>
      </Card>

      <SectionHeader title={t('backup.title')} />
      <Card>
        <View style={styles.accountRow}>
          <IconTile icon="upload" color={theme.info} />
          <View style={styles.flex}>
            <ThemedText type="bodyMedium">
              {extras?.lastBackup ? t('backup.last').replace('{date}', date(extras.lastBackup)) : t('backup.never')}
            </ThemedText>
            <ThemedText type="label" themeColor="textSecondary">
              {t('backup.hint')}
            </ThemedText>
          </View>
        </View>
        <View style={styles.formActions}>
          <View style={styles.flex}>
            <Button label={t('backup.restore')} icon="download" variant="secondary" onPress={pickBackup} />
          </View>
          <View style={styles.flex}>
            <Button label={t('backup.export')} icon="upload" loading={backingUp} onPress={() => runBackup(backUp)} />
          </View>
        </View>
      </Card>

      <Button label={t('settings.erase')} icon="trash" variant="destructive" onPress={confirmErase} />

      <Card style={styles.privacy}>
        <IconTile icon="lock" color={theme.brand} />
        <View style={styles.flex}>
          <ThemedText type="h4">{t('settings.privacyTitle')}</ThemedText>
          <ThemedText themeColor="textSecondary">{t('settings.privacy')}</ThemedText>
        </View>
      </Card>

      {APP_VERSION ? (
        <ThemedText type="label" themeColor="textSecondary" style={styles.version}>
          {num(t('settings.version').replace('{version}', APP_VERSION))}
        </ThemedText>
      ) : null}
    </Screen>
  );
}

function PreferenceRow({
  icon,
  label,
  hint,
  children,
}: {
  icon: IconId;
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={styles.prefRow}>
      <View style={styles.prefHeader}>
        <Icon id={icon} size={18} color={theme.textSecondary} />
        <View style={styles.flex}>
          <ThemedText type="bodyMedium">{label}</ThemedText>
          {hint && (
            <ThemedText type="label" themeColor="textSecondary">
              {hint}
            </ThemedText>
          )}
        </View>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  prefRow: { gap: Space.sm },
  prefHeader: { flexDirection: 'row', alignItems: 'center', gap: Space.md },
  accountRow: { flexDirection: 'row', alignItems: 'center', gap: Space.md, minHeight: Size.button },
  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    minHeight: Size.touch,
    paddingTop: Space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  balanceForm: { gap: Space.md, paddingBottom: Space.md },
  addForm: { gap: Space.md, paddingTop: Space.lg, borderTopWidth: StyleSheet.hairlineWidth },
  formActions: { flexDirection: 'row', alignItems: 'center', gap: Space.md },
  privacy: { flexDirection: 'row', alignItems: 'center' },
  version: { textAlign: 'center' },
});
