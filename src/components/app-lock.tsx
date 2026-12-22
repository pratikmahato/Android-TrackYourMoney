import * as LocalAuthentication from 'expo-local-authentication';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, IconTile } from '@/components/ui';
import { ScreenPadding, Space } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { usePrefs } from '@/i18n/prefs';

/** Time in the background after which Hisab locks again. */
const LOCK_AFTER_MS = 30_000;

/** Set while AppLock is mounted: any successful confirmation also unlocks the app. */
let onConfirmed: (() => void) | null = null;

/** Asks for the phone's fingerprint, face or PIN; resolves true once the person is confirmed. */
export async function confirmOwner(promptMessage: string, cancelLabel: string): Promise<boolean> {
  const result = await LocalAuthentication.authenticateAsync({ promptMessage, cancelLabel });
  if (result.success) onConfirmed?.();
  return result.success;
}

/** True if the phone has any screen lock (PIN, pattern, password or biometrics) to unlock with. */
export async function hasScreenLock(): Promise<boolean> {
  return (await LocalAuthentication.getEnrolledLevelAsync()) !== LocalAuthentication.SecurityLevel.NONE;
}

/**
 * Covers the app while App lock is on and Hisab is locked: at launch, and after it has been in the
 * background for LOCK_AFTER_MS. Short trips away (the PIN screen, a share sheet) don't lock it.
 */
export function AppLock() {
  const { appLock, loaded, t } = usePrefs();
  const theme = useTheme();
  const [locked, setLocked] = useState(true);
  const hiddenAt = useRef<number | null>(null);
  const prompting = useRef(false);

  // Confirming in Settings (to turn App lock on) also counts as unlocking, so the open app stays open.
  useEffect(() => {
    onConfirmed = () => setLocked(false);
    return () => {
      onConfirmed = null;
    };
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        hiddenAt.current = Date.now();
      } else if (state === 'active' && hiddenAt.current !== null) {
        if (Date.now() - hiddenAt.current > LOCK_AFTER_MS) setLocked(true);
        hiddenAt.current = null;
      }
    });
    return () => sub.remove();
  }, []);

  const unlock = useCallback(async () => {
    if (prompting.current) return;
    prompting.current = true;
    try {
      await confirmOwner(t('lock.prompt'), t('add.cancel'));
    } finally {
      prompting.current = false;
    }
  }, [t]);

  const showing = loaded && appLock === 'on' && locked;
  useEffect(() => {
    if (showing) unlock();
  }, [showing, unlock]);

  // Until the stored setting is read, cover the app rather than flash its contents.
  if (!loaded) return <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.background }]} />;
  if (!showing) return null;

  return (
    <View style={[StyleSheet.absoluteFill, styles.screen, { backgroundColor: theme.background }]}>
      <IconTile icon="lock" color={theme.brand} size={64} />
      <ThemedText type="h2" accessibilityRole="header" style={styles.center}>
        {t('lock.title')}
      </ThemedText>
      <ThemedText themeColor="textSecondary" style={styles.center}>
        {t('lock.body')}
      </ThemedText>
      <View style={styles.button}>
        <Button label={t('lock.unlock')} icon="lock" onPress={unlock} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { alignItems: 'center', justifyContent: 'center', gap: Space.lg, padding: ScreenPadding },
  center: { textAlign: 'center' },
  button: { alignSelf: 'stretch' },
});
