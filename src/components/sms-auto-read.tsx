import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { AppState, Linking, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, Icon, Notice } from '@/components/ui';
import { Size, Space } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { usePrefs } from '@/i18n/prefs';
import { HisabSms, importRecentSms } from '@/lib/android-sms';
import { notifyDataChanged } from '@/lib/data-events';
import { haptic } from '@/lib/haptics';
import { syncInboxReminder } from '@/lib/reminders';

/** Android "sms" build only: SMS permission and importing past bank SMS. */
export function SmsAutoRead() {
  const db = useSQLiteContext();
  const theme = useTheme();
  const { t, num } = usePrefs();
  const [granted, setGranted] = useState(() => HisabSms?.hasSmsPermission() ?? false);
  const [denied, setDenied] = useState(false);
  const [importing, setImporting] = useState(false);
  const [imported, setImported] = useState<number | null>(null);

  // The permission is often granted in Android Settings (see sms.autoDenied), so check again on return.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active' || !HisabSms) return;
      const ok = HisabSms.hasSmsPermission();
      setGranted(ok);
      if (ok) setDenied(false);
    });
    return () => sub.remove();
  }, []);

  async function allow() {
    if (!HisabSms) return;
    haptic.select();
    const response = await HisabSms.requestSmsPermission().catch(() => null);
    const ok = response?.granted ?? HisabSms.hasSmsPermission();
    setGranted(ok);
    setDenied(!ok);
    if (ok) haptic.success();
  }

  async function importRecent() {
    haptic.select();
    setImporting(true);
    try {
      const added = await importRecentSms(db, 30);
      setImported(added);
      if (added > 0) {
        notifyDataChanged();
        haptic.success();
        await syncInboxReminder(db, t);
      }
    } catch {
      haptic.warn();
      setImported(0);
    } finally {
      setImporting(false);
    }
  }

  return (
    <View style={[styles.section, { borderTopColor: theme.border }]}>
      <View style={styles.header}>
        <Icon id="lock" size={18} color={theme.textSecondary} />
        <View style={styles.flex}>
          <ThemedText type="bodyMedium">{t('sms.autoTitle')}</ThemedText>
          <ThemedText type="label" themeColor="textSecondary">
            {granted ? t('sms.autoOn') : t('sms.autoHint')}
          </ThemedText>
        </View>
      </View>
      {granted ? (
        <Button
          label={t('sms.importRecent')}
          icon="download"
          variant="secondary"
          loading={importing}
          disabled={importing}
          onPress={importRecent}
        />
      ) : (
        <Button label={t('sms.autoAllow')} icon="checkmark" onPress={allow} />
      )}
      {denied && (
        <>
          <Notice tone="warning" message={t('sms.autoDenied')} />
          <Button label={t('sms.openAppInfo')} icon="gear" variant="secondary" onPress={() => Linking.openSettings()} />
        </>
      )}
      {imported !== null && (
        <Notice
          tone="info"
          message={imported > 0 ? t('sms.imported').replace('{count}', num(String(imported))) : t('sms.importedNone')}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  section: { gap: Space.md, paddingTop: Space.md, borderTopWidth: StyleSheet.hairlineWidth, minHeight: Size.touch },
  header: { flexDirection: 'row', alignItems: 'center', gap: Space.md },
});
