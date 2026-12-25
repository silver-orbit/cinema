import { keepPreviousData, useQuery } from '@tanstack/react-query';

import {
  getPaymentCase,
  listPaymentCases,
  type PaymentCaseDetail,
  type PaymentCasesQuery,
} from './payments.fixture';

export const paymentCaseKeys = {
  list: (query: PaymentCasesQuery) => ['payments-admin', 'list', query] as const,
  detail: (orderId: string) => ['payments-admin', 'detail', orderId] as const,
};

/** Provisional until #214: reads the payments fixture, not a real endpoint. */
export function usePaymentCases(query: PaymentCasesQuery) {
  return useQuery({
    queryKey: paymentCaseKeys.list(query),
    placeholderData: keepPreviousData,
    queryFn: () => listPaymentCases(query),
  });
}

export function usePaymentCase(orderId: string) {
  return useQuery<PaymentCaseDetail>({
    queryKey: paymentCaseKeys.detail(orderId),
    enabled: !!orderId,
    retry: false,
    queryFn: () => getPaymentCase(orderId),
  });
}
