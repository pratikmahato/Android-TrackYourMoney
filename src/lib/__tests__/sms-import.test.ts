import { newMessages } from '@/lib/sms-import';

const sms = (body: string, receivedAt: number) => ({ body, sender: 'NABIL', receivedAt });

describe('newMessages', () => {
  it('skips texts already in the inbox', () => {
    const found = [sms('NPR 500 debited', 2), sms('NPR 900 credited', 1)];
    expect(newMessages(found, new Set(['NPR 500 debited']))).toEqual([sms('NPR 900 credited', 1)]);
  });

  it('keeps one copy of a text and orders oldest first', () => {
    const found = [sms('B NPR 2', 3), sms('A NPR 1', 1), sms('B NPR 2', 2)];
    expect(newMessages(found, new Set()).map((m) => [m.body, m.receivedAt])).toEqual([
      ['A NPR 1', 1],
      ['B NPR 2', 2],
    ]);
  });

  it('trims bodies and drops empty ones', () => {
    expect(newMessages([sms('  NPR 5 paid \n', 1), sms('   ', 2)], new Set(['x']))).toEqual([sms('NPR 5 paid', 1)]);
  });
});
