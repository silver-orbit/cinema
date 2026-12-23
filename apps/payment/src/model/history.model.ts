import type {
  PaymentAttempt,
  PaymentAttemptsQuery,
  PaymentEventHistory,
  PaymentEventsQuery,
} from '@repo/backend';

export type PaginatedHistory<T> = {
  readonly items: T[];
  readonly page: number;
  readonly limit: number;
  readonly total: number;
};

export interface PaymentHistoryReader {
  attempts(query: PaymentAttemptsQuery): Promise<PaginatedHistory<PaymentAttempt>>;
  events(query: PaymentEventsQuery): Promise<PaginatedHistory<PaymentEventHistory>>;
}
