import { useMutation } from '@tanstack/react-query';
import { resendOrderTickets as generatedResendOrderTickets } from '@/api/generated/endpoints/orders/orders';
import type { TicketEmailReceiptResponse } from '@/api/generated/model';

export type { TicketEmailReceiptResponse };

type ResendOptions = {
  /** Act on the verified guest lookup even while a customer is signed in in this browser. */
  asGuest?: boolean;
};

export function resendOrderTickets(
  orderId: string,
  idempotencyKey: string,
  { asGuest = false }: ResendOptions = {},
) {
  return generatedResendOrderTickets(orderId, {
    headers: { 'Idempotency-Key': idempotencyKey.toLowerCase() },
    anonymous: asGuest,
  });
}

/** Mutation wrapper over Orval's `resendOrderTickets` passing per-action lowercase UUID `Idempotency-Key`. */
export function useResendOrderTickets(options?: ResendOptions) {
  return useMutation({
    mutationFn: ({ orderId, idempotencyKey }: { orderId: string; idempotencyKey: string }) =>
      resendOrderTickets(orderId, idempotencyKey, options),
  });
}
