import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  getAdminOrderDetail,
  listAdminOrders,
  type AdminOrderDetail,
  type AdminOrderList,
  type AdminOrdersQuery,
} from './orders.fixture';

export const adminOrdersKeys = {
  list: (query: AdminOrdersQuery) => ['orders-admin', 'list', query] as const,
  detail: (orderId: string, scopeCinemaId?: string) =>
    ['orders-admin', 'detail', orderId, scopeCinemaId] as const,
};

/** Provisional until #214: reads the orders fixture, not a real endpoint. */
export function useAdminOrders(query: AdminOrdersQuery, enabled = true) {
  return useQuery<AdminOrderList>({
    queryKey: adminOrdersKeys.list(query),
    enabled,
    placeholderData: keepPreviousData,
    queryFn: () => listAdminOrders(query),
  });
}

/** Provisional until #214: `scopeCinemaId` enforces the manager's cinema like the API will. */
export function useAdminOrderDetail(orderId: string, scopeCinemaId?: string, enabled = true) {
  return useQuery<AdminOrderDetail>({
    queryKey: adminOrdersKeys.detail(orderId, scopeCinemaId),
    enabled: enabled && !!orderId,
    queryFn: () => getAdminOrderDetail(orderId, scopeCinemaId),
  });
}
