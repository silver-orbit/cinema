import { useGetAdminOrder, useListAdminOrders } from '@/api/generated/endpoints/orders/orders';
import {
  ListAdminOrdersSortItem,
  type ListAdminOrdersParams,
  type ListAdminOrdersStatus,
} from '@/api/generated/model';
import { ORDERS_PAGE_SIZE, type OrderSort } from './orders.search';

export type AdminOrdersQueryInput = {
  from: string;
  to: string;
  cinemaId?: string;
  status?: ListAdminOrdersStatus;
  q?: string;
  sort: OrderSort;
  page: number;
  limit?: number;
};

const SORT_TO_API: Record<OrderSort, ListAdminOrdersSortItem> = {
  createdAt: ListAdminOrdersSortItem['createdAt:desc'],
  totalAmount: ListAdminOrdersSortItem['totalAmount:desc'],
};

export function useAdminOrders(query: AdminOrdersQueryInput, enabled = true) {
  const trimmedQ = query.q?.trim();
  const params: ListAdminOrdersParams = {
    from: query.from,
    to: query.to,
    page: query.page,
    limit: query.limit ?? ORDERS_PAGE_SIZE,
    sort: [SORT_TO_API[query.sort]],
    ...(query.cinemaId ? { cinemaId: query.cinemaId } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(trimmedQ ? { q: trimmedQ } : {}),
  };

  return useListAdminOrders(params, {
    query: {
      enabled,
      placeholderData: (previousData, previousQuery) => {
        const prevParams = previousQuery?.queryKey[1] as ListAdminOrdersParams | undefined;
        return prevParams?.cinemaId === params.cinemaId ? previousData : undefined;
      },
    },
  });
}

export function useAdminOrderDetail(orderId: string, enabled = true) {
  return useGetAdminOrder(orderId, {
    query: {
      enabled: enabled && Boolean(orderId),
    },
  });
}
