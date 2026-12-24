import {
  getMyOrder,
  listMyOrders,
  useGetMyOrder,
  useListMyOrders,
} from '@/api/generated/endpoints/me/me';
import type { BookingDetailResponse, BookingSummaryPage } from '@/api/generated/model';
import { CUSTOMER_ORDERS_PAGE_SIZE } from './customer-orders.helpers';

export type { BookingDetailResponse, BookingSummaryPage };
export { getMyOrder, listMyOrders };

/**
 * User-scoped query keys so switching accounts or signing out can never display
 * another customer's cached order list, details, or electronic tickets.
 */
export const customerOrdersKeys = {
  all: ['/me/orders'] as const,
  byUser: (userId: string) => ['/me/orders', userId] as const,
  list: (userId: string, page: number, limit = CUSTOMER_ORDERS_PAGE_SIZE) =>
    ['/me/orders', userId, 'list', { page, limit }] as const,
  detail: (userId: string, orderId: string) => ['/me/orders', userId, 'detail', orderId] as const,
};

export function useCustomerOrders(
  params: { userId: string | undefined; page: number; limit?: number },
  options: { enabled: boolean },
) {
  const limit = params.limit ?? CUSTOMER_ORDERS_PAGE_SIZE;
  return useListMyOrders(
    { page: params.page, limit },
    {
      query: {
        queryKey: customerOrdersKeys.list(params.userId ?? '', params.page, limit),
        enabled: options.enabled && Boolean(params.userId),
        retry: false,
        refetchOnWindowFocus: false,
        staleTime: 0,
        gcTime: 0,
      },
    },
  );
}

export function useCustomerOrder(
  params: { userId: string | undefined; orderId: string | undefined },
  options: { enabled: boolean },
) {
  return useGetMyOrder(params.orderId ?? '', {
    query: {
      queryKey: customerOrdersKeys.detail(params.userId ?? '', params.orderId ?? ''),
      enabled: options.enabled && Boolean(params.userId) && Boolean(params.orderId),
      retry: false,
      refetchOnWindowFocus: false,
      staleTime: 0,
      gcTime: 0,
    },
  });
}
