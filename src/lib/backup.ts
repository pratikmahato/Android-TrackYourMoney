/**
 * A backup is one JSON file with every table's rows. Tables are listed parents
 * first, so restoring them in this order satisfies foreign keys.
 */
export const BACKUP_TABLES = [
  'accounts',
  'categories',
  'transactions',
  'budgets',
  'loans',
  'loan_payments',
  'sms_inbox',
  'recurring',
  'settings',
] as const;

export type BackupTable = (typeof BACKUP_TABLES)[number];
export type BackupRow = Record<string, string | number | null>;

export type Backup = {
  app: 'hisab';
  format: 1;
  /** Database schema version the backup was taken at. */
  schema: number;
  createdAt: string;
  tables: Partial<Record<BackupTable, BackupRow[]>>;
};

export type ParsedBackup = { ok: true; backup: Backup } | { ok: false; error: 'invalid' | 'newer' };

function isCell(value: unknown): value is string | number | null {
  return value === null || typeof value === 'string' || typeof value === 'number';
}

/**
 * Checks a file's text before anything is replaced: it must be a Hisab backup whose
 * rows are plain values, and not from a newer schema than this build understands.
 * Unknown tables are dropped; older backups simply lack newer tables.
 */
export function parseBackup(text: string, currentSchema: number): ParsedBackup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'invalid' };
  }
  if (typeof data !== 'object' || data === null) return { ok: false, error: 'invalid' };
  const raw = data as Record<string, unknown>;
  if (raw.app !== 'hisab' || raw.format !== 1 || typeof raw.schema !== 'number' || typeof raw.createdAt !== 'string') {
    return { ok: false, error: 'invalid' };
  }
  if (raw.schema > currentSchema) return { ok: false, error: 'newer' };
  if (typeof raw.tables !== 'object' || raw.tables === null) return { ok: false, error: 'invalid' };

  const tables: Backup['tables'] = {};
  const given = raw.tables as Record<string, unknown>;
  for (const name of BACKUP_TABLES) {
    const rows = given[name];
    if (rows === undefined) continue;
    if (!Array.isArray(rows)) return { ok: false, error: 'invalid' };
    for (const row of rows) {
      if (typeof row !== 'object' || row === null || Array.isArray(row)) return { ok: false, error: 'invalid' };
      if (!Object.values(row).every(isCell)) return { ok: false, error: 'invalid' };
    }
    tables[name] = rows as BackupRow[];
  }
  if (!tables.accounts?.length) return { ok: false, error: 'invalid' };
  return { ok: true, backup: { app: 'hisab', format: 1, schema: raw.schema, createdAt: raw.createdAt, tables } };
}

/** "hisab-backup-2026-11-02.json" */
export function backupFileName(isoDate: string): string {
  return `hisab-backup-${isoDate}.json`;
}

/** Whole days since the last backup, or null if there has never been one. */
export function daysSinceBackup(lastBackup: string | undefined, today: string): number | null {
  if (!lastBackup) return null;
  const ms = new Date(`${today}T00:00:00`).getTime() - new Date(`${lastBackup}T00:00:00`).getTime();
  return Number.isFinite(ms) ? Math.max(0, Math.round(ms / 86_400_000)) : null;
}
