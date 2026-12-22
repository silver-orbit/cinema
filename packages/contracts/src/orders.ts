import { z } from 'zod';

export const ORDER_STATUSES = [
  'pending',
  'pending_payment',
  'paid',
  'expired',
  'cancelled',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const MAX_ORDER_TOTAL_VND = 10_000_000;
export const MAX_ORDER_SEATS = 8;
export const MAX_ORDER_PORTIONS = 20;

export function countPortions(items: readonly { quantity: number }[]) {
  return items.reduce((sum, item) => sum + item.quantity, 0);
}
const amount = z.int().nonnegative().max(2_147_483_647);
const id = z.uuid().toLowerCase();
const name = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((value) => !value.includes('\0'), 'Invalid contact name');

export const orderSelectionSchema = z.strictObject({
  seatIds: z
    .array(id)
    .min(1)
    .max(MAX_ORDER_SEATS)
    .refine((ids) => new Set(ids).size === ids.length, 'Duplicate seat'),
  concessions: z
    .array(z.strictObject({ concessionId: id, quantity: z.int().positive() }))
    .refine((items) => countPortions(items) <= MAX_ORDER_PORTIONS, 'At most 20 portions per order')
    .refine(
      (items) => new Set(items.map((item) => item.concessionId)).size === items.length,
      'Duplicate concession',
    ),
  contact: z.strictObject({
    name,
    email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  }),
});
export const createOrderSchema = orderSelectionSchema.extend({ showtimeId: id });
export const editOrderSchema = orderSelectionSchema
  .partial({ contact: true })
  .extend({ version: z.int().positive() });
export type CreateOrder = z.infer<typeof createOrderSchema>;
export type EditOrder = z.infer<typeof editOrderSchema>;

const item = z.object({ label: z.string(), unitAmount: amount, lineAmount: amount });
export const checkoutSchema = z.object({
  orderId: id,
  bookingCode: z.string(),
  status: z.enum(ORDER_STATUSES),
  version: z.int().positive(),
  expiresAt: z.iso.datetime(),
  paymentExpiresAt: z.iso.datetime().nullable(),
  currency: z.literal('VND'),
  totalAmount: amount,
  screening: z.object({
    showtimeId: id,
    cinemaName: z.string(),
    roomName: z.string(),
    movieTitle: z.string(),
    startAt: z.iso.datetime(),
  }),
  items: z.array(
    z.discriminatedUnion('kind', [
      item.extend({
        kind: z.literal('seat'),
        seatId: id,
        quantity: z.literal(1),
        seatTypeCode: z.string(),
        maxOccupancy: z.int().min(1).max(4),
      }),
      item.extend({
        kind: z.literal('concession'),
        concessionId: id,
        quantity: z.int().positive(),
      }),
    ]),
  ),
});
export type Checkout = z.infer<typeof checkoutSchema>;

export const orderReceiptSchema = checkoutSchema.pick({
  orderId: true,
  bookingCode: true,
  version: true,
  status: true,
  totalAmount: true,
  expiresAt: true,
});
export type OrderReceipt = z.infer<typeof orderReceiptSchema>;

export const confirmOrderPaymentSchema = z.strictObject({
  version: z.int().positive(),
});
export type ConfirmOrderPayment = z.infer<typeof confirmOrderPaymentSchema>;

/** Provider-neutral QR: 'vietqr' is a bank-transfer EMV payload, 'url' opens the pay page. */
export const paymentQrSchema = z.object({
  format: z.enum(['vietqr', 'url']),
  data: z.string().min(1).max(2048),
  bankBin: z.string().nullable(),
  accountNumber: z.string().nullable(),
  accountName: z.string().nullable(),
  transferNote: z.string().nullable(),
});
export type PaymentQr = z.infer<typeof paymentQrSchema>;

export const orderPaymentSchema = z.object({
  paymentId: z.uuid(),
  checkoutExpiresAt: z.iso.datetime().optional(),
  checkoutUrl: z.url({ protocol: /^https?$/ }),
  paymentExpiresAt: z.iso.datetime(),
  qr: paymentQrSchema.nullable(),
});
export type OrderPayment = z.infer<typeof orderPaymentSchema>;
