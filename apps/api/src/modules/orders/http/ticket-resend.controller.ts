import type { AuthContext } from '@/common/auth';
import { SuccessResponse } from '@repo/contracts';
import type { BookingAccessService } from '../services/booking-access.service';
import type { TicketResendService } from '../services/ticket-resend.service';
import { BOOKING_LOOKUP_COOKIE, type BookingLookupCookies } from './booking-lookup.dto';
import type { TicketEmailReceiptResponse } from './ticket-resend.dto';

export class TicketResendController {
  constructor(
    private readonly resends: TicketResendService,
    private readonly access: BookingAccessService,
  ) {}

  async resend(
    id: string,
    key: string,
    auth: AuthContext | undefined,
    cookies: BookingLookupCookies,
  ): Promise<TicketEmailReceiptResponse> {
    const scope = await this.access.scope(auth, cookies[BOOKING_LOOKUP_COOKIE]);
    return SuccessResponse.of(await this.resends.resend(scope, id, key));
  }
}
