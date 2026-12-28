import { describe, expect, it } from 'vitest';
import { bankAccountSchema, BANKS, maskAccountNumber, requestRefundSchema } from '../src';

const account = { bankBin: '970436', accountNumber: '0123456789', accountName: 'Nguyen Van An' };

describe('bankAccountSchema', () => {
  it('normalizes what people paste from a banking app', () => {
    expect(
      bankAccountSchema.parse({
        ...account,
        accountNumber: ' 0123 456 789 ',
        accountName: '  Nguyen  Van An ',
      }),
    ).toEqual({ ...account, accountName: 'NGUYEN VAN AN' });
  });

  it.each([
    { bankBin: '000000' },
    { bankBin: '97043' },
    { accountNumber: '12345' },
    { accountNumber: '1'.repeat(20) },
    { accountNumber: '0123-456-789' },
    { accountNumber: '+84901234567' },
    { accountNumber: '12345\u017f\u0131' },
    { accountName: 'A' },
    { accountName: '\u200b\u200b' },
    { accountName: '\u202eNA NAV' },
    { accountName: 'NGUYEN\u0007AN' },
    { accountName: '\u3164\u3164' },
    { accountName: 'A\u034fB' },
    { accountName: '12345' },
    { accountName: ' '.repeat(5) },
    { amount: 1 },
  ])('rejects %j', (change) => {
    expect(bankAccountSchema.safeParse({ ...account, ...change }).success).toBe(false);
  });

  it('keeps Vietnamese names, composed or not', () => {
    for (const accountName of ['NGUYỄN VĂN ÂN', 'NGUYỄN VĂN ÂN'.normalize('NFD')])
      expect(bankAccountSchema.parse({ ...account, accountName }).accountName).toBe(accountName);
  });

  it('takes a phone number as the account number of a MoMo wallet', () => {
    const wallet = { ...account, bankBin: '971025', accountNumber: '090 123 4567' };
    expect(bankAccountSchema.parse(wallet)).toMatchObject({
      bankBin: '971025',
      accountNumber: '0901234567',
    });
  });

  it('lists every bank once', () => {
    expect(new Set(BANKS.map((bank) => bank.bin)).size).toBe(BANKS.length);
  });
});

it('never accepts an amount from the customer', () => {
  expect(requestRefundSchema.safeParse({ version: 3, account }).success).toBe(true);
  expect(requestRefundSchema.safeParse({ version: 3, account, amount: 1 }).success).toBe(false);
});

it('shows only the last four digits', () => {
  expect(maskAccountNumber('0123456789')).toBe('******6789');
  expect(maskAccountNumber('123456')).toBe('******3456');
});
