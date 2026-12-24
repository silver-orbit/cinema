import { useQuery } from '@tanstack/react-query';
import {
  getAdminOrderDetail,
  listAdminOrders,
  type AdminOrderDetail,
  type AdminOrderList,
  type AdminOrdersQuery,
  type FixtureCinema,
} from './orders.fixture';

export const adminOrdersKeys = {
  list: (query: AdminOrdersQuery, cinemas?: readonly FixtureCinema[]) =>
    ['orders-admin', 'list', query, cinemas?.map((c) => c.id) ?? null] as const,
  detail: (orderId: string, scopeCinemaId?: string, cinemas?: readonly FixtureCinema[]) =>
    ['orders-admin', 'detail', orderId, scopeCinemaId, cinemas?.map((c) => c.id) ?? null] as const,
};

/** TODO(#280): swap to Orval GET /admin/orders hook once #280 merges to OpenAPI. */
export function useAdminOrders(
  query: AdminOrdersQuery,
  enabled = true,
  cinemas?: readonly FixtureCinema[],
) {
  return useQuery<AdminOrderList>({
    queryKey: adminOrdersKeys.list(query, cinemas),
    enabled,
    placeholderData: (previousData, previousQuery) => {
      const prevQuery = previousQuery?.queryKey[2] as AdminOrdersQuery | undefined;
      return prevQuery?.cinemaId === query.cinemaId ? previousData : undefined;
    },
    queryFn: () => listAdminOrders(query, cinemas?.length ? { cinemas } : undefined),
  });
}

/** TODO(#280): swap to Orval GET /admin/orders/{id} hook once #280 merges to OpenAPI. */
export function useAdminOrderDetail(
  orderId: string,
  scopeCinemaId?: string,
  enabled = true,
  cinemas?: readonly FixtureCinema[],
) {
  return useQuery<AdminOrderDetail>({
    queryKey: adminOrdersKeys.detail(orderId, scopeCinemaId, cinemas),
    enabled: enabled && !!orderId,
    queryFn: () =>
      getAdminOrderDetail(orderId, scopeCinemaId, cinemas?.length ? { cinemas } : undefined),
  });
}
