import { COMMON_ERROR_CODE } from '@repo/contracts';
import { useMutation } from '@tanstack/react-query';
import { z } from 'zod';
import { ApiError, apiFetch } from '@/api/client';
import {
  getGetOrderCheckoutQueryKey,
  getOrderCheckout,
  useGetOrderCheckout,
} from '@/api/generated/endpoints/orders/orders';

export { getGetOrderCheckoutQueryKey, getOrderCheckout, useGetOrderCheckout };

const confirmOrderPaymentDataSchema = z.object({
  paymentId: z.string().min(1),
  checkoutUrl: z.string().min(1),
  status: z.string().optional(),
  paymentExpiresAt: z.string().optional(),
  expiresAt: z.string().optional(),
});

const confirmOrderPaymentResponseSchema = z.object({
  data: confirmOrderPaymentDataSchema,
});

export type ConfirmOrderPaymentResult = z.infer<typeof confirmOrderPaymentDataSchema>;

export type ConfirmOrderPaymentPayload = {
  version: number;
};

/**
 * Confirms a pending order (or resumes an active pending_payment link before paymentExpiresAt).
 * Sends only `version` — amount, expiration, and redirect URLs are always controlled by the server.
 */
// TODO(#152): replace this wrapper with the Orval-generated hook once #152 merges.
export async function confirmOrderPayment(
  orderId: string,
  payload: ConfirmOrderPaymentPayload,
): Promise<ConfirmOrderPaymentResult> {
  const response = await apiFetch<unknown>(`/orders/${encodeURIComponent(orderId)}/payment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ version: payload.version }),
  });
  const parsed = confirmOrderPaymentResponseSchema.safeParse(response);
  if (!parsed.success) {
    throw new ApiError(502, COMMON_ERROR_CODE.INTERNAL, 'Invalid payment checkout response');
  }
  return parsed.data.data;
}

/**
 * Cancels a pending order and releases its reserved seats without creating a replacement order.
 */
// TODO(#149): replace this wrapper with the Orval-generated hook once #149 merges.
export async function cancelPendingOrder(orderId: string): Promise<void> {
  await apiFetch<void>(`/orders/${encodeURIComponent(orderId)}`, {
    method: 'DELETE',
  });
}

export function useConfirmOrderPayment(orderId: string) {
  return useMutation({
    mutationKey: ['confirmOrderPayment', orderId] as const,
    mutationFn: (payload: ConfirmOrderPaymentPayload) => confirmOrderPayment(orderId, payload),
  });
}

export function useCancelPendingOrder(orderId: string) {
  return useMutation({
    mutationKey: ['cancelPendingOrder', orderId] as const,
    mutationFn: () => cancelPendingOrder(orderId),
  });
}

/**
 * Distinguishes an unmounted backend endpoint (Express `404 NOT_FOUND` or `501 NOT_IMPLEMENTED`)
 * from a real order lookup failure (`404 ORDER.NOT_FOUND`).
 */
export function isEndpointUnavailableError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  if (error.status === 405 || error.status === 501) return true;
  if (error.code === COMMON_ERROR_CODE.NOT_IMPLEMENTED) return true;
  return error.status === 404 && error.code === COMMON_ERROR_CODE.NOT_FOUND;
}
