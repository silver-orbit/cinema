import type {
  PaymentAttempt,
  PaymentAttemptsQuery,
  PaymentEventHistory,
  PaymentEventsQuery,
} from '@repo/backend';
import type { PaginatedHistory, PaymentHistoryReader } from '@/model/history.model';

export class HistoryService {
  constructor(private readonly reader: PaymentHistoryReader) {}

  listAttempts(query: PaymentAttemptsQuery): Promise<PaginatedHistory<PaymentAttempt>> {
    return this.reader.attempts(query);
  }

  listEvents(query: PaymentEventsQuery): Promise<PaginatedHistory<PaymentEventHistory>> {
    return this.reader.events(query);
  }
}
