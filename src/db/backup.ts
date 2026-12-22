import type { SQLiteDatabase } from 'expo-sqlite';

import { SCHEMA_VERSION } from '@/db/migrations';
import { BACKUP_TABLES, type Backup, type BackupRow } from '@/lib/backup';

export const LAST_BACKUP_SETTING = 'last_backup';

export async function exportBackup(db: SQLiteDatabase): Promise<Backup> {
  const tables: Backup['tables'] = {};
  for (const table of BACKUP_TABLES) {
    tables[table] = await db.getAllAsync<BackupRow>(`SELECT * FROM ${table}`);
  }
  return { app: 'hisab', format: 1, schema: SCHEMA_VERSION, createdAt: new Date().toISOString(), tables };
}

/**
 * Replaces every row with the backup's, in one transaction: if anything fails,
 * nothing changes. Only columns this schema has are copied; columns an older
 * backup lacks take their defaults.
 */
export async function restoreBackup(db: SQLiteDatabase, backup: Backup) {
  await db.withTransactionAsync(async () => {
    for (const table of [...BACKUP_TABLES].reverse()) {
      await db.execAsync(`DELETE FROM ${table}`);
    }
    await db.execAsync('DELETE FROM sqlite_sequence');
    for (const table of BACKUP_TABLES) {
      const rows = backup.tables[table];
      if (!rows?.length) continue;
      const known = new Set(
        (await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`)).map((c) => c.name)
      );
      for (const row of rows) {
        const columns = Object.keys(row).filter((c) => known.has(c));
        if (columns.length === 0) continue;
        await db.runAsync(
          `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
          ...columns.map((c) => row[c])
        );
      }
    }
  });
}
