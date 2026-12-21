import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { usePrefs } from '@/i18n/prefs';
import { HisabSms, moveQueuedSms } from '@/lib/android-sms';
import { syncInboxReminder } from '@/lib/reminders';

/**
 * Android only (renders nothing). Brings SMS into the inbox:
 * - text shared to Hisab opens the same /sms intake the iOS Shortcut uses;
 * - in the sms build, bank SMS queued by the receiver are moved in when the app starts or returns
 *   to the foreground, and straight away while it's open.
 */
export function AndroidSmsIntake() {
  const db = useSQLiteContext();
  const { t } = usePrefs();

  useEffect(() => {
    if (!HisabSms) return;
    const sms = HisabSms;

    const openShared = (text: string | null) => {
      if (text?.trim()) router.push({ pathname: '/sms', params: { text } });
    };
    const moveQueued = () => {
      moveQueuedSms(db)
        .then((added) => (added > 0 ? syncInboxReminder(db, t) : undefined))
        .catch(() => {});
    };

    openShared(sms.consumeSharedText());
    moveQueued();

    const shared = sms.addListener('onSharedText', () => openShared(sms.consumeSharedText()));
    const queued = sms.addListener('onSmsQueued', moveQueued);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') moveQueued();
    });
    return () => {
      shared.remove();
      queued.remove();
      appState.remove();
    };
    // `t` only labels the reminder; re-subscribing on a language change isn't needed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db]);

  return null;
}
