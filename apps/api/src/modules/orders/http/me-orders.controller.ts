import type { AuthContext } from '@/common/auth';
import type { PageQuery } from '@/common/requests';
import { ForbiddenException } from '@repo/backend';
import type { BookingHistoryService } from '../services/booking-history.service';
import {
  bookingDetailResponse,
  bookingPageResponse,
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
    return bookingPageResponse(await this.history.list({ userId: customerId(auth) }, query));
  }

  async get(auth: AuthContext, id: string): Promise<BookingDetailResponse> {
    return bookingDetailResponse(await this.history.get({ userId: customerId(auth) }, id));
  }
}
