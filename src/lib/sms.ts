import NepaliDate from 'nepali-date-converter';

import type { TxnType } from '@/lib/categories';
import { toISODate } from '@/lib/dates';
import { toLatinDigits, toPaisa } from '@/lib/money';
import { parseEntry } from '@/lib/parser';

type SmsAccount = { id: number; name: string; kind: string };

export type SmsTransaction = {
  amount: number;
  type: TxnType;
  accountId: number | null;
  /** Set for ATM withdrawals, which move money from the bank to Cash. */
  toAccountId: number | null;
  date: string;
  note: string;
  categoryKey: string | null;
};

const NOT_A_TRANSACTION = /\b(otp|one[\s-]?time|password|pin code|verification code)\b/i;
// Offers and ads quote prices ("EMI from NPR 3273/mo") without any money moving.
const PROMOTION = /\b(congrat\w*|eligible|offers?|apply now|visit (?:our|the|nearest)|exchange bonus|limited time|hurry)\b/i;
const ATM = /\b(atm|cash withdrawal|withdrawn at atm)\b/i;
const DEBIT = /\b(debited|debit|dr\.?|withdrawn|withdrawal|paid|payment of|purchase|spent|sent|deducted|transferred to)\b/i;
const CREDIT = /\b(credited|credit|cr\.?|deposited|deposit|received|refund(?:ed)?|transferred from)\b/i;

// "NPR 1,500.00", "Rs.500", "रु ५००", and "NPR. 1500"
const AMOUNT = /(?:npr|rs|inr|रु|रू)\.?\s*:?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/gi;
// Balance figures look like amounts but aren't the transaction.
const BALANCE_BEFORE = /(bal|balance|avl|available|limit)[^0-9]{0,15}$/i;

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function findAmount(text: string): number | null {
  for (const match of text.matchAll(AMOUNT)) {
    const before = text.slice(Math.max(0, match.index - 25), match.index);
    if (BALANCE_BEFORE.test(before)) continue;
    const value = Number(match[1].replace(/,/g, ''));
    if (value > 0) return toPaisa(value);
  }
  return null;
}

/** Builds an ISO date, treating years 2070+ as Bikram Sambat. Null if invalid. */
function makeDate(year: number, month: number, day: number): string | null {
  if (year < 100) year += 2000;
  if (month < 1 || month > 12 || day < 1 || day > 32) return null;
  if (year >= 2070) {
    try {
      return toISODate(new NepaliDate(year, month - 1, day).toJsDate());
    } catch {
      return null;
    }
  }
  const date = new Date(year, month - 1, day);
  return date.getMonth() === month - 1 ? toISODate(date) : null;
}

function findDate(text: string): string | null {
  let m = text.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (m) return makeDate(+m[1], +m[2], +m[3]);
  m = text.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/);
  if (m) return makeDate(+m[3], +m[2], +m[1]);
  m = text.match(/\b(\d{1,2})[-\s]([a-z]{3})[a-z]*[-\s,]+(\d{2,4})\b/i);
  if (m) {
    const month = MONTHS.indexOf(m[2].toLowerCase()) + 1;
    if (month > 0) return makeDate(+m[3], month, +m[1]);
  }
  return null;
}

/** The merchant or purpose: "Remarks: X", "at X", "to X", "for X". */
function findNote(text: string): string {
  const m =
    text.match(/\b(?:remarks?|narration|details?|desc)\s*[:\-]\s*([^.\n]+)/i) ??
    text.match(/\b(?:at|to|for|from)\s+([A-Za-z][^.\n,]*?)(?=\s+on\b|\s+via\b|[.,\n]|$)/i);
  const note = m?.[1].trim().replace(/\s+/g, ' ') ?? '';
  // Account numbers are not a useful note.
  return /^(your\s+)?a\/?c\b|^\W*x{2,}|^#/i.test(note) ? '' : note.slice(0, 60);
}

type KnownSender = { codes: string[]; name: string; kind: 'bank' | 'wallet'; match: string };

/**
 * Banks and wallets by the short codes they use as the SMS sender or prefix ("SBL_Alert:"). `match` is a
 * word that appears in the user's own account name for it; `name` is offered for a new account.
 */
const KNOWN_SENDERS: KnownSender[] = [
  { codes: ['sbl'], name: 'Siddhartha Bank', kind: 'bank', match: 'siddhartha' },
  { codes: ['nabil'], name: 'Nabil Bank', kind: 'bank', match: 'nabil' },
  { codes: ['nic', 'nicasia'], name: 'NIC Asia Bank', kind: 'bank', match: 'nic' },
  { codes: ['gbime', 'gibl'], name: 'Global IME Bank', kind: 'bank', match: 'global' },
  { codes: ['nmb'], name: 'NMB Bank', kind: 'bank', match: 'nmb' },
  { codes: ['sanima'], name: 'Sanima Bank', kind: 'bank', match: 'sanima' },
  { codes: ['kbl', 'kumari'], name: 'Kumari Bank', kind: 'bank', match: 'kumari' },
  { codes: ['pcbl', 'prime'], name: 'Prime Commercial Bank', kind: 'bank', match: 'prime' },
  { codes: ['prabhu'], name: 'Prabhu Bank', kind: 'bank', match: 'prabhu' },
  { codes: ['nbl'], name: 'Nepal Bank', kind: 'bank', match: 'nepal bank' },
  { codes: ['rbb', 'rbbl'], name: 'Rastriya Banijya Bank', kind: 'bank', match: 'rastriya' },
  { codes: ['hbl'], name: 'Himalayan Bank', kind: 'bank', match: 'himalayan' },
  { codes: ['ebl'], name: 'Everest Bank', kind: 'bank', match: 'everest' },
  { codes: ['scb', 'scbnl'], name: 'Standard Chartered', kind: 'bank', match: 'standard' },
  { codes: ['mbl'], name: 'Machhapuchchhre Bank', kind: 'bank', match: 'machhapuchchhre' },
  { codes: ['lsl', 'laxmi'], name: 'Laxmi Sunrise Bank', kind: 'bank', match: 'laxmi' },
  { codes: ['ctz', 'citizens'], name: 'Citizens Bank', kind: 'bank', match: 'citizens' },
  { codes: ['adbl'], name: 'Agricultural Development Bank', kind: 'bank', match: 'agricultural' },
  { codes: ['esewa'], name: 'eSewa', kind: 'wallet', match: 'esewa' },
  { codes: ['khalti'], name: 'Khalti', kind: 'wallet', match: 'khalti' },
];

function tokensOf(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean)
    .map((t) => t.replace(/alerts?$/, ''))
    .filter(Boolean);
}

function knownSenderIn(text: string): KnownSender | undefined {
  const tokens = tokensOf(text);
  return KNOWN_SENDERS.find((k) => k.codes.some((code) => tokens.includes(code)));
}

/** The sender plus the message's own "SBL_Alert:"-style prefix: who the SMS is from. */
function senderText(text: string, sender: string): string {
  const prefix = text.match(/^\s*([A-Za-z_\- ]{2,30}?)\s*:/)?.[1] ?? '';
  return `${sender} ${prefix}`;
}

function nameWords(name: string): string[] {
  return name
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word.length >= 3 && !['bank', 'ltd', 'limited', 'account'].includes(word));
}

function matchAccount(haystack: string, accounts: SmsAccount[]): SmsAccount | undefined {
  const text = haystack.toLowerCase();
  const known = tokensOf(text)
    .map((t) => KNOWN_SENDERS.find((k) => k.codes.includes(t))?.match ?? '')
    .join(' ');
  const expanded = `${text} ${known}`;
  return accounts.find((a) => nameWords(a.name).some((word) => expanded.includes(word)));
}

/**
 * The account the SMS is about. The sender and the message's own prefix ("SBL_Alert:") name it; the rest
 * of the text can name the other side of a transfer ("for NABIL /…"), so it only counts after them.
 */
function findAccount(text: string, sender: string, accounts: SmsAccount[]): number | null {
  const named =
    matchAccount(senderText(text, sender), accounts) ??
    matchAccount(text.slice(-40), accounts) ??
    matchAccount(text, accounts);
  return named?.id ?? accounts.find((a) => a.kind === 'bank')?.id ?? null;
}

export type AccountSuggestion = {
  name: string;
  kind: 'bank' | 'wallet';
  /** The balance the SMS reports after this transaction, in paisa, if it gives one. */
  balanceAfter: number | null;
};

const BALANCE = /\b(?:avl\.?|available|avail\.?)?\s*bal(?:ance)?\.?\s*(?:is|:|-)?\s*(?:npr|rs|inr|रु|रू)\.?\s*:?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i;

/** The account balance an SMS reports ("Bal NPR 20,000.00"), in paisa. */
export function smsBalance(body: string): number | null {
  const m = toLatinDigits(body).match(BALANCE);
  return m ? toPaisa(Number(m[1].replace(/,/g, ''))) : null;
}

/**
 * The bank or wallet that sent this SMS, when the user has no account for it yet, so recording can offer
 * to add one. Null when the sender isn't recognised or already has an account.
 */
export function missingSenderAccount(body: string, sender: string, accounts: SmsAccount[]): AccountSuggestion | null {
  const text = toLatinDigits(body);
  const known = knownSenderIn(senderText(text, sender));
  if (!known) return null;
  const has = accounts.some((a) => a.name.toLowerCase().includes(known.match));
  return has ? null : { name: known.name, kind: known.kind, balanceAfter: smsBalance(text) };
}

/** Money actually moved: a debit/credit word, no OTP or promotion wording. */
function isTransactionText(text: string): boolean {
  if (NOT_A_TRANSACTION.test(text) || PROMOTION.test(text)) return false;
  return DEBIT.test(text) || CREDIT.test(text) || ATM.test(text);
}

/** Cheap check for lists and counts: reads as a completed transaction with an amount. */
export function looksLikeTransaction(body: string): boolean {
  const text = toLatinDigits(body);
  return isTransactionText(text) && findAmount(text) !== null;
}

/**
 * Reads a bank or wallet SMS. Returns null for messages that aren't a completed
 * transaction (OTPs, promotions, or anything without an amount).
 */
export function parseBankSms(
  body: string,
  { sender = '', receivedOn, accounts }: { sender?: string; receivedOn: string; accounts: SmsAccount[] }
): SmsTransaction | null {
  const text = toLatinDigits(body);
  if (!isTransactionText(text)) return null;
  const amount = findAmount(text);
  if (amount === null) return null;

  const debit = text.search(DEBIT);
  const credit = text.search(CREDIT);
  const isAtm = ATM.test(text);
  let type: TxnType = 'expense';
  if (isAtm) type = 'transfer';
  else if (credit !== -1 && (debit === -1 || credit < debit)) type = 'income';

  const date = findDate(text);
  const note = isAtm ? 'ATM' : findNote(text);
  const accountId = findAccount(text, sender, accounts);
  const cash = accounts.find((a) => a.kind === 'cash' && a.id !== accountId);

  return {
    amount,
    type: type === 'transfer' && !cash ? 'expense' : type,
    accountId,
    toAccountId: type === 'transfer' ? (cash?.id ?? null) : null,
    // Dates in the future or missing fall back to when the SMS arrived.
    date: date && date <= receivedOn ? date : receivedOn,
    note,
    categoryKey: note ? parseEntry(note, { today: receivedOn, accounts: [] }).categoryKey : null,
  };
}
