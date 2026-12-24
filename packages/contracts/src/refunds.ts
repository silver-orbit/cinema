import { z } from 'zod';

/** Retail banks by NAPAS BIN, and MoMo, which banks can transfer to by the wallet's phone number. */
export const BANKS = [
  { bin: '970436', name: 'Vietcombank' },
  { bin: '970415', name: 'VietinBank' },
  { bin: '970418', name: 'BIDV' },
  { bin: '970405', name: 'Agribank' },
  { bin: '970422', name: 'MBBank' },
  { bin: '970407', name: 'Techcombank' },
  { bin: '970416', name: 'ACB' },
  { bin: '970432', name: 'VPBank' },
  { bin: '970423', name: 'TPBank' },
  { bin: '970403', name: 'Sacombank' },
  { bin: '970437', name: 'HDBank' },
  { bin: '970441', name: 'VIB' },
  { bin: '970443', name: 'SHB' },
  { bin: '970448', name: 'OCB' },
  { bin: '970426', name: 'MSB' },
  { bin: '970431', name: 'Eximbank' },
  { bin: '970440', name: 'SeABank' },
  { bin: '970449', name: 'LPBank' },
  { bin: '970429', name: 'SCB' },
  { bin: '970425', name: 'ABBANK' },
  { bin: '970428', name: 'Nam A Bank' },
  { bin: '970409', name: 'Bac A Bank' },
  { bin: '970412', name: 'PVcomBank' },
  { bin: '970419', name: 'NCB' },
  { bin: '970427', name: 'VietABank' },
  { bin: '970430', name: 'PGBank' },
  { bin: '970433', name: 'VietBank' },
  { bin: '970438', name: 'BaoViet Bank' },
  { bin: '970452', name: 'KienlongBank' },
  { bin: '970454', name: 'BVBank' },
  { bin: '970400', name: 'Saigonbank' },
  { bin: '970414', name: 'MBV' },
  { bin: '970444', name: 'VCBNeo' },
  { bin: '970446', name: 'Co-opBank' },
  { bin: '970424', name: 'Shinhan Bank' },
  { bin: '970434', name: 'Indovina Bank' },
  { bin: '970457', name: 'Woori Bank' },
  { bin: '970406', name: 'Vikki Bank' },
  { bin: '970408', name: 'GPBank' },
  { bin: '970410', name: 'Standard Chartered' },
  { bin: '970421', name: 'VRB' },
  { bin: '970439', name: 'Public Bank' },
  { bin: '970442', name: 'Hong Leong Bank' },
  { bin: '970458', name: 'UOB' },
  { bin: '458761', name: 'HSBC' },
  { bin: '422589', name: 'CIMB' },
  { bin: '546034', name: 'CAKE' },
  { bin: '546035', name: 'Ubank' },
  { bin: '963388', name: 'Timo' },
  { bin: '971025', name: 'MoMo' },
] as const;
export type BankBin = (typeof BANKS)[number]['bin'];
const BANK_BINS = new Set<string>(BANKS.map((bank) => bank.bin));

export const REFUND_SOURCES = ['cancellation', 'late_payment'] as const;
export type RefundSource = (typeof REFUND_SOURCES)[number];
/** `processing` and `failed` are reserved for automatic transfers. */
export const REFUND_STATUSES = [
  'awaiting_account',
  'requested',
  'processing',
  'succeeded',
  'failed',
] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];
export const REFUND_METHODS = ['manual', 'payos'] as const;
export type RefundMethod = (typeof REFUND_METHODS)[number];
export const CANCELLATION_BLOCKS = [
  'not_paid',
  'deadline_passed',
  'concessions_collected',
  'ticket_checked_in',
  'amount_too_small',
] as const;
export type CancellationBlock = (typeof CANCELLATION_BLOCKS)[number];

export const bankAccountSchema = z.strictObject({
  bankBin: z
    .string()
    .regex(/^\d{6}$/)
    .refine((bin) => BANK_BINS.has(bin), 'Unsupported bank'),
  accountNumber: z
    .string()
    .max(40)
    .transform((value) => value.replace(/\s+/g, ''))
    // Check before changing case: some non-ASCII letters turn into ASCII ones when uppercased.
    .pipe(z.string().regex(/^[A-Za-z0-9]{6,19}$/, 'Use 6 to 19 letters or digits'))
    .transform((value) => value.toUpperCase()),
  accountName: z
    .string()
    .transform((value) => value.trim().replace(/\s+/g, ' ').toUpperCase())
    .pipe(
      z
        .string()
        .min(2)
        .max(100)
        // Staff read this name before they transfer: no hidden or direction-changing characters.
        .refine(
          (value) =>
            /\p{L}/u.test(value) && !/[\p{C}\p{Default_Ignorable_Code_Point}]/u.test(value),
          'Invalid account name',
        ),
    ),
});
export type BankAccount = z.infer<typeof bankAccountSchema>;

const amount = z.int().positive().max(2_147_483_647);
const percent = z.int().min(1).max(100);

/** What the bill promises before the customer pays. */
export const cancellationPolicySchema = z.object({
  refundable: z.boolean(),
  deadline: z.iso.datetime().nullable(),
  refundPercent: percent.nullable(),
  refundAmount: amount.nullable(),
});
export type CancellationPolicy = z.infer<typeof cancellationPolicySchema>;

/** Whether the owner can cancel now; percent and amount are null when they cannot. */
export const cancellationSchema = z.object({
  allowed: z.boolean(),
  reason: z.enum(CANCELLATION_BLOCKS).nullable(),
  deadline: z.iso.datetime().nullable(),
  refundPercent: percent.nullable(),
  refundAmount: amount.nullable(),
});
export type Cancellation = z.infer<typeof cancellationSchema>;

export const refundViewSchema = z.strictObject({
  refundId: z.uuid(),
  source: z.enum(REFUND_SOURCES),
  status: z.enum(REFUND_STATUSES),
  amount,
  percent,
  account: z
    .strictObject({
      bankBin: z.string(),
      accountNumberMasked: z.string().regex(/^\*{6}[A-Z0-9]{4}$/),
      accountName: z.string(),
    })
    .nullable(),
  accountIssue: z.string().nullable(),
  createdAt: z.iso.datetime(),
  completedAt: z.iso.datetime().nullable(),
});
export type RefundView = z.infer<typeof refundViewSchema>;

export const requestRefundSchema = z.strictObject({
  version: z.int().positive(),
  account: bankAccountSchema,
});
export type RequestRefund = z.infer<typeof requestRefundSchema>;

export function maskAccountNumber(value: string) {
  return '******' + value.slice(-4);
}
