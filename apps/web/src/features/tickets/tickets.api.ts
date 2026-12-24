import { useMutation } from '@tanstack/react-query';
import {
  getGetOrderTicketsQueryKey,
  getOrderTickets as generatedGetOrderTickets,
  resendOrderTickets as generatedResendOrderTickets,
  useGetOrderTickets,
} from '@/api/generated/endpoints/orders/orders';
import type { OrderTicketsResponse, TicketEmailReceiptResponse } from '@/api/generated/model';

export type { OrderTicketsResponse, TicketEmailReceiptResponse };

export const orderTicketsKeys = {
  all: ['/orders', 'tickets'] as const,
  byOrder: (orderId: string) => getGetOrderTicketsQueryKey(orderId),
};

export function getOrderTickets(orderId: string, signal?: AbortSignal) {
  return generatedGetOrderTickets(orderId, { signal });
}

export function resendOrderTickets(orderId: string, idempotencyKey: string) {
  return generatedResendOrderTickets(orderId, {
    headers: { 'Idempotency-Key': idempotencyKey.toLowerCase() },
  });
}

/**
 * Loads electronic tickets for an order right after checkout (#230) using Orval's `useGetOrderTickets`.
 * Keeps `staleTime: 0` and `gcTime: 0` so sensitive ticket codes and QR payloads are cleared on unmount.
 */
export function useOrderTickets(orderId: string | undefined, options: { enabled: boolean }) {
  return useGetOrderTickets(orderId ?? '', {
    query: {
      enabled: options.enabled && Boolean(orderId),
      retry: false,
      refetchOnWindowFocus: false,
      staleTime: 0,
      gcTime: 0,
    },
  });
}

/** Mutation wrapper over Orval's `resendOrderTickets` passing per-action lowercase UUID `Idempotency-Key`. */
export function useResendOrderTickets() {
  return useMutation({
    mutationFn: ({ orderId, idempotencyKey }: { orderId: string; idempotencyKey: string }) =>
      resendOrderTickets(orderId, idempotencyKey),
  });
}
