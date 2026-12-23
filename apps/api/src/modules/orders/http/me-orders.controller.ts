import type { AuthContext } from '@/common/auth';
import type { PageQuery } from '@/common/requests';
import { ForbiddenException } from '@repo/backend';
import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { BookingHistoryService } from '../services/booking-history.service';
import {
  bookingDetailResponseSchema,
  toBookingDetail,
  toBookingSummary,
  type BookingDetailResponse,
  type BookingPageResponse,
} from './booking-history.dto';

/** Like the /orders routes: only a customer account has bookings; staff and admins get 403. */
function customerId(auth: AuthContext) {
  if (auth.role !== 'customer') throw new ForbiddenException();
  return auth.userId;
}

export class MeOrdersController {
  constructor(private readonly history: BookingHistoryService) {}

  async list(auth: AuthContext, query: PageQuery): Promise<BookingPageResponse> {
    const { evaluatedAt, ...page } = await this.history.list({ userId: customerId(auth) }, query);
    return {
      ...PaginatedResponse.of({ ...page, items: page.items.map(toBookingSummary) }),
      timestamp: evaluatedAt.toISOString(),
    };
  }

  async get(auth: AuthContext, id: string): Promise<BookingDetailResponse> {
    const order = await this.history.get({ userId: customerId(auth) }, id);
    // Parsing enforces the ticket rules of the contract before anything leaves the server.
    return {
      ...bookingDetailResponseSchema.parse(SuccessResponse.of(toBookingDetail(order))),
      timestamp: order.evaluatedAt.toISOString(),
    };
  }
}
