import type { AuthContext } from '@/common/auth';
import { ForbiddenException, UnauthorizedException } from '@repo/backend';
import { SuccessResponse } from '@repo/contracts';
import type { HistoryScope } from '../model/orders.model';
import { lookupScope, type BookingLookupService } from '../services/booking-lookup.service';
import type { TicketResendService } from '../services/ticket-resend.service';
import { BOOKING_LOOKUP_COOKIE, type BookingLookupCookies } from './booking-lookup.dto';
import type { TicketEmailReceiptResponse } from './ticket-resend.dto';

export class TicketResendController {
  constructor(
    private readonly resends: TicketResendService,
    private readonly lookup: BookingLookupService,
  ) {}

  async resend(
    id: string,
    key: string,
    auth: AuthContext | undefined,
    cookies: BookingLookupCookies,
  ): Promise<TicketEmailReceiptResponse> {
    return SuccessResponse.of(await this.resends.resend(await this.scope(auth, cookies), id, key));
  }

  /** A signed-in customer acts on their own orders; otherwise a live lookup grant is needed. */
  private async scope(
    auth: AuthContext | undefined,
    cookies: BookingLookupCookies,
  ): Promise<HistoryScope> {
    if (auth) {
      if (auth.role !== 'customer') throw new ForbiddenException();
      return { userId: auth.userId };
    }
    const grant = await this.lookup.grant(cookies[BOOKING_LOOKUP_COOKIE]);
    if (!grant)
      throw new UnauthorizedException({
        message: 'Sign in or verify your email to resend tickets',
      });
    return lookupScope(grant);
  }
}
