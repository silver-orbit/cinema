import { successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import {
  cancellationPolicySchema,
  checkoutSchema,
  ticketAccessSchema,
  orderTicketsSchema,
  orderReceiptSchema,
  SuccessResponse,
  type Checkout,
  type OrderReceipt,
} from '@repo/contracts';
import type { CreatedOrder } from '../services/create-order.service';
import type { CheckoutBill } from '../services/order.policy';

export const createOrderHeadersSchema = z.object({
  'idempotency-key': z
    .uuid()
    .toLowerCase()
    .describe('Reuse this UUID for retries of the same order.'),
});
export const orderReceiptResponseSchema = successResponseSchema(
  orderReceiptSchema,
  'OrderReceiptResponse',
);

export const orderVersionQuerySchema = z.object({
  version: z
    .string()
    .regex(/^[1-9]\d*$/)
    .pipe(z.coerce.number<string>().int().max(2147483647))
    .openapi({ type: 'integer', minimum: 1, maximum: 2147483647 }),
});

export { lowercaseIdParamsSchema as orderParamsSchema } from '@/common/requests';

const checkoutAccess = checkoutSchema.extend({
  ...ticketAccessSchema.shape,
  cancellationPolicy: cancellationPolicySchema,
});
export const checkoutResponseSchema = successResponseSchema(checkoutAccess, 'CheckoutResponse');
export const orderTicketsResponseSchema = successResponseSchema(
  orderTicketsSchema,
  'OrderTicketsResponse',
);
export type CheckoutResponse = z.infer<typeof checkoutResponseSchema>;

export function toBillItems({ seats, concessions }: Pick<CheckoutBill, 'seats' | 'concessions'>) {
  return [
    ...seats.map(({ seatId, seatLabel, seatTypeCode, maxOccupancy, unitAmount }) => ({
      kind: 'seat' as const,
      seatId,
      label: seatLabel,
      seatTypeCode,
      maxOccupancy,
      unitAmount,
      quantity: 1 as const,
      lineAmount: unitAmount,
    })),
    ...concessions.map(({ concessionId, concessionName, quantity, unitAmount }) => ({
      kind: 'concession' as const,
      concessionId,
      label: concessionName,
      quantity,
      unitAmount,
      lineAmount: quantity * unitAmount,
    })),
  ];
}

/** Expose only checkout data, never owner credentials, contact details or retry hashes. */
export function toCheckout(order: CheckoutBill): Checkout {
  const { showtimeId, cinemaName, roomName, movieTitle, startAt } = order;
  return {
    orderId: order.id,
    bookingCode: order.bookingCode,
    version: order.version,
    status: order.status,
    expiresAt: order.expiresAt.toISOString(),
    paymentExpiresAt: order.paymentExpiresAt?.toISOString() ?? null,
    currency: 'VND',
    totalAmount: order.totalAmount,
    screening: { showtimeId, cinemaName, roomName, movieTitle, startAt: startAt.toISOString() },
    items: toBillItems(order),
  };
}

export function toOrderReceipt(order: CreatedOrder): OrderReceipt {
  return {
    orderId: order.id,
    bookingCode: order.bookingCode,
    status: order.status,
    version: order.version,
    totalAmount: order.totalAmount,
    expiresAt: order.expiresAt.toISOString(),
  };
}

export type OrderReceiptResponse = z.infer<typeof orderReceiptResponseSchema>;

export function checkoutResponse(
  bill: CheckoutBill,
  options: { validate: boolean; ticketsIssuedAt?: string | null },
): CheckoutResponse {
  const ticketsIssuedAt = options.ticketsIssuedAt ?? null;
  const dto = {
    ...toCheckout(bill),
    cancellationPolicy: {
      ...bill.cancellationPolicy,
      deadline: bill.cancellationPolicy.deadline?.toISOString() ?? null,
    },
    ticketsIssuedAt,
    availableActions: ticketsIssuedAt ? ['view_tickets' as const] : [],
  };
  return {
    ...SuccessResponse.of(options.validate ? checkoutAccess.parse(dto) : dto),
    timestamp: bill.evaluatedAt.toISOString(),
  };
}
