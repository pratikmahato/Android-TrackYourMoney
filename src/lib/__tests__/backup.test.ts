import { backupFileName, daysSinceBackup, parseBackup } from '@/lib/backup';

const valid = {
  app: 'hisab',
  format: 1,
  schema: 10,
  createdAt: '2026-11-02T10:00:00.000Z',
  tables: {
    accounts: [{ id: 1, name: 'Cash', kind: 'cash', opening_balance: 0 }],
    transactions: [{ id: 1, amount: 25_000, type: 'expense', note: '', category_id: null }],
    unknown_table: [{ x: 1 }],
  },
};

describe('parseBackup', () => {
  it('accepts a Hisab backup and keeps only known tables', () => {
    const result = parseBackup(JSON.stringify(valid), 10);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(Object.keys(result.backup.tables)).toEqual(['accounts', 'transactions']);
      expect(result.backup.tables.transactions?.[0].amount).toBe(25_000);
    }
  });

  it('accepts a backup from an older schema', () => {
    expect(parseBackup(JSON.stringify({ ...valid, schema: 7 }), 10).ok).toBe(true);
  });

  it('refuses a backup from a newer schema', () => {
    expect(parseBackup(JSON.stringify({ ...valid, schema: 11 }), 10)).toEqual({ ok: false, error: 'newer' });
  });

  it('refuses anything that is not a well-formed Hisab backup', () => {
    const invalid = { ok: false, error: 'invalid' };
    expect(parseBackup('not json', 10)).toEqual(invalid);
    expect(parseBackup(JSON.stringify({ ...valid, app: 'other' }), 10)).toEqual(invalid);
    expect(parseBackup(JSON.stringify({ ...valid, tables: { accounts: [] } }), 10)).toEqual(invalid);
    expect(parseBackup(JSON.stringify({ ...valid, tables: { accounts: [{ id: { nested: 1 } }] } }), 10)).toEqual(
      invalid
    );
    expect(parseBackup(JSON.stringify({ ...valid, tables: { ...valid.tables, loans: 'x' } }), 10)).toEqual(invalid);
  });
});

describe('backup helpers', () => {
  it('names the file by date', () => {
    expect(backupFileName('2026-11-02')).toBe('hisab-backup-2026-11-02.json');
  });

  it('counts days since the last backup', () => {
    expect(daysSinceBackup(undefined, '2026-11-02')).toBeNull();
    expect(daysSinceBackup('2026-10-03', '2026-11-02')).toBe(30);
    expect(daysSinceBackup('2026-11-02', '2026-11-02')).toBe(0);
  });
});
