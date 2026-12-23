import type { PageQuery } from '@/common/requests';
import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { BookingHistoryService } from '../services/booking-history.service';
import {
  bookingDetailResponseSchema,
  toBookingDetail,
  toBookingSummary,
  type BookingDetailResponse,
  type BookingPageResponse,
} from './booking-history.dto';

export class BookingHistoryController {
  constructor(private readonly history: BookingHistoryService) {}

  async list(userId: string, query: PageQuery): Promise<BookingPageResponse> {
    const { evaluatedAt, ...page } = await this.history.list(userId, query);
    return {
      ...PaginatedResponse.of({ ...page, items: page.items.map(toBookingSummary) }),
      timestamp: evaluatedAt.toISOString(),
    };
  }

  async get(userId: string, id: string): Promise<BookingDetailResponse> {
    const order = await this.history.get(userId, id);
    // Parsing enforces the ticket rules of the contract before anything leaves the server.
    return {
      ...bookingDetailResponseSchema.parse(SuccessResponse.of(toBookingDetail(order))),
      timestamp: order.evaluatedAt.toISOString(),
    };
  }
}
