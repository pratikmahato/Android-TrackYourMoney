import { useFocusEffect } from 'expo-router';
import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';

import { onDataChanged } from '@/lib/data-events';

/**
 * Loads data whenever the screen gains focus (so other tabs' edits show up)
 * or something changes it in the background, and returns a `reload` for refreshing after local changes.
 */
export function useFocusData<T>(load: (db: SQLiteDatabase) => Promise<T>): [T | null, () => Promise<void>] {
  const db = useSQLiteContext();
  const [data, setData] = useState<T | null>(null);

  const reload = useCallback(() => load(db).then(setData), [db, load]);

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload])
  );
  useEffect(() => onDataChanged(() => void reload()), [reload]);

  return [data, reload];
}
