import type { PageQuery } from '@/common/requests';
import { UnauthorizedException } from '@repo/backend';
import { SuccessResponse, type BookingLookup, type VerifyBookingLookup } from '@repo/contracts';
import type { Response } from 'express';
import type { BookingHistoryService } from '../services/booking-history.service';
import { lookupScope, type BookingLookupService } from '../services/booking-lookup.service';
import {
  bookingDetailResponse,
  bookingPageResponse,
  type BookingDetailResponse,
  type BookingPageResponse,
} from './booking-history.dto';
import {
  BOOKING_LOOKUP_COOKIE,
  clearBookingLookupCookie,
  setBookingLookupCookie,
  type BookingLookupCookies,
  type BookingLookupSessionResponse,
} from './booking-lookup.dto';

export class BookingLookupController {
  constructor(
    private readonly lookup: BookingLookupService,
    private readonly history: BookingHistoryService,
    private readonly ttlSeconds: number,
  ) {}

  request(body: BookingLookup, requestId?: string): Promise<void> {
    return this.lookup.request(body, requestId);
  }

  async verify(body: VerifyBookingLookup, res: Response): Promise<BookingLookupSessionResponse> {
    const { token, expiresAt } = await this.lookup.verify(body);
    setBookingLookupCookie(res, token, this.ttlSeconds);
    return SuccessResponse.of({ expiresAt: expiresAt.toISOString() });
  }

  async end(cookies: BookingLookupCookies, res: Response): Promise<void> {
    await this.lookup.end(cookies[BOOKING_LOOKUP_COOKIE]);
    clearBookingLookupCookie(res);
  }

  async list(cookies: BookingLookupCookies, query: PageQuery): Promise<BookingPageResponse> {
    return bookingPageResponse(await this.history.list(await this.scope(cookies), query));
  }

  async get(cookies: BookingLookupCookies, id: string): Promise<BookingDetailResponse> {
    return bookingDetailResponse(await this.history.get(await this.scope(cookies), id));
  }

  /** Re-read on every request, so an expired grant stops working right away. */
  private async scope(cookies: BookingLookupCookies) {
    const grant = await this.lookup.grant(cookies[BOOKING_LOOKUP_COOKIE]);
    if (!grant) throw new UnauthorizedException({ message: 'Verify your email to see bookings' });
    return lookupScope(grant);
  }
}
