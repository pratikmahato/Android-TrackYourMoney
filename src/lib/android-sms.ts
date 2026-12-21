import type { SQLiteDatabase } from 'expo-sqlite';

import { HisabSms } from '../../modules/hisab-sms/src';
import { addInboxSms, knownInboxBodies } from '@/db/repo';
import { newMessages, type PhoneSms } from '@/lib/sms-import';

export { HisabSms };

const DAY_MS = 24 * 60 * 60 * 1000;

/** True only in the Android "sms" build, which can read bank SMS by itself. */
export function autoReadAvailable(): boolean {
  return HisabSms?.isAutoReadAvailable() ?? false;
}

async function addAll(db: SQLiteDatabase, messages: PhoneSms[]): Promise<number> {
  for (const sms of messages) {
    await addInboxSms(db, sms.body, sms.sender, { receivedAt: new Date(sms.receivedAt).toISOString() });
  }
  return messages.length;
}

/**
 * Moves SMS the receiver queued while the app was closed into the inbox. Every queued message is a
 * separate delivery, so identical texts (two equal payments) are all kept.
 */
export async function moveQueuedSms(db: SQLiteDatabase): Promise<number> {
  const queued = HisabSms?.drainQueue() ?? [];
  return addAll(db, [...queued].sort((a, b) => a.receivedAt - b.receivedAt));
}

/** Adds bank SMS from the phone's inbox for the last `days` days, skipping ones Hisab already has. */
export async function importRecentSms(db: SQLiteDatabase, days = 30): Promise<number> {
  if (!HisabSms) return 0;
  const found = await HisabSms.readInbox(Date.now() - days * DAY_MS);
  const known = await knownInboxBodies(db, found.map((sms) => sms.body));
  return addAll(db, newMessages(found, known));
}
