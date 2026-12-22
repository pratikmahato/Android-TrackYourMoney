import { looksLikeTransaction, missingSenderAccount, parseBankSms, smsBalance } from '@/lib/sms';

const accounts = [
  { id: 1, name: 'Cash', kind: 'cash' },
  { id: 2, name: 'Nabil Bank', kind: 'bank' },
  { id: 3, name: 'NIC Asia', kind: 'bank' },
  { id: 4, name: 'eSewa', kind: 'wallet' },
];
const ctx = { receivedOn: '2026-10-22', accounts };

describe('parseBankSms', () => {
  it('reads a debit and ignores the balance figure', () => {
    const sms =
      'Dear Customer, your A/C ##1234 has been debited by NPR 1,500.00 on 21-10-2026. Remarks: Bhatbhateni. Avl Bal: NPR 25,300.50';
    expect(parseBankSms(sms, { ...ctx, sender: 'NABIL_ALERT' })).toEqual({
      amount: 150_000,
      type: 'expense',
      accountId: 2,
      toAccountId: null,
      date: '2026-10-21',
      note: 'Bhatbhateni',
      categoryKey: 'groceries',
    });
  });

  it('reads a credit with the balance listed first', () => {
    const sms = 'Bal: NPR 9,000.00. NPR 45,000.00 has been credited to your A/C 12XXXX56 on 2026/10/20. Remarks: Salary Oct';
    expect(parseBankSms(sms, { ...ctx, sender: 'NICASIA' })).toMatchObject({
      amount: 4_500_000,
      type: 'income',
      accountId: 3,
      date: '2026-10-20',
      note: 'Salary Oct',
    });
  });

  it('treats an ATM withdrawal as a transfer to cash', () => {
    const sms = 'NPR 5,000 withdrawn from your A/C ##1234 at ATM on 22-Oct-2026.';
    expect(parseBankSms(sms, { ...ctx, sender: 'NABIL' })).toMatchObject({
      amount: 500_000,
      type: 'transfer',
      accountId: 2,
      toAccountId: 1,
      note: 'ATM',
    });
  });

  it('reads wallet payments with a merchant', () => {
    const sms = 'You have successfully paid Rs. 450.00 to Himalayan Java via eSewa.';
    expect(parseBankSms(sms, { ...ctx, sender: 'eSewa' })).toMatchObject({
      amount: 45_000,
      type: 'expense',
      accountId: 4,
      note: 'Himalayan Java',
      date: '2026-10-22',
    });
  });

  it('converts Bikram Sambat dates', () => {
    const sms = 'Your A/C has been debited by NPR 200 on 2083/07/05.';
    expect(parseBankSms(sms, ctx)?.date).toBe('2026-10-22');
  });

  it('falls back to the received date for future or invalid dates', () => {
    expect(parseBankSms('NPR 100 debited on 30-12-2027', ctx)?.date).toBe('2026-10-22');
    expect(parseBankSms('NPR 100 debited on 45-13-2026', ctx)?.date).toBe('2026-10-22');
  });

  it('skips OTPs and messages without an amount', () => {
    expect(parseBankSms('Your OTP for NPR 500 payment is 482913.', ctx)).toBeNull();
    expect(parseBankSms('Dashain offer! Visit your nearest branch.', ctx)).toBeNull();
  });

  it('handles Devanagari digits', () => {
    expect(parseBankSms('रु ५०० debited from your account', ctx)?.amount).toBe(50_000);
  });

  it('skips promotions that quote a price', () => {
    const sms =
      'HFL Alert: Congrats! You are eligible for 36-mo EMI on Galaxy S Series, starting at NPR 3273/mo. Enjoy exchange bonus up to NPR 10,000. Visit nearest store with this SMS.';
    expect(parseBankSms(sms, ctx)).toBeNull();
    expect(looksLikeTransaction(sms)).toBe(false);
  });

  it("charges the sending bank, not a bank named in the remarks", () => {
    const withSiddhartha = [...accounts, { id: 5, name: 'Siddhartha Bank', kind: 'bank' }];
    const sms =
      'SBL_Alert: Dear RAM, AC 0###11112222, NPR 500.00 withdrawn on 17/12/2026 13:12:22 for NABIL /Ram Sharma/rent/ Siddhartha Bank';
    expect(parseBankSms(sms, { receivedOn: '2026-12-17', accounts: withSiddhartha, sender: 'SBL_Alert' })).toMatchObject({
      amount: 50_000,
      type: 'expense',
      accountId: 5,
      date: '2026-12-17',
    });
  });

  it('reads a Nabil deposit with the bank only in the prefix', () => {
    const sms =
      'NABIL_ALERT: Dear Customer, Your 024##11111 has been deposited by NPR 500.00 on 17/12/2026 13:12:44, Remarks: ACCOUNTFT:Ram S';
    expect(parseBankSms(sms, { receivedOn: '2026-12-17', accounts, sender: '' })).toMatchObject({
      amount: 50_000,
      type: 'income',
      accountId: 2,
    });
  });
});

describe('smsBalance', () => {
  it('reads the balance in its common forms', () => {
    expect(smsBalance('NPR 500 debited. Avl Bal: NPR 25,300.50')).toBe(2_530_050);
    expect(smsBalance('Bal NPR 20,000.00 as of today')).toBe(2_000_000);
    expect(smsBalance('Your balance is Rs. 1,200')).toBe(120_000);
    expect(smsBalance('NPR 500.00 withdrawn on 17/12/2026')).toBeNull();
  });
});

describe('missingSenderAccount', () => {
  const sms = 'SBL_Alert: Dear RAM, NPR 500.00 withdrawn on 17/12/2026 for NABIL /Ram/. Bal NPR 9,500.00';

  it('suggests the sending bank with its balance when there is no account for it', () => {
    expect(missingSenderAccount(sms, '', accounts)).toEqual({ name: 'Siddhartha Bank', kind: 'bank', balanceAfter: 950_000 });
  });

  it('suggests nothing once the account exists, or for unknown senders', () => {
    const withSiddhartha = [...accounts, { id: 5, name: 'Siddhartha', kind: 'bank' }];
    expect(missingSenderAccount(sms, '', withSiddhartha)).toBeNull();
    expect(missingSenderAccount('HFL Alert: NPR 500 paid', '', accounts)).toBeNull();
  });

  it('recognises the sender address too', () => {
    expect(missingSenderAccount('NPR 200 paid to merchant', 'KHALTI', accounts)).toMatchObject({ name: 'Khalti', kind: 'wallet' });
  });
});
