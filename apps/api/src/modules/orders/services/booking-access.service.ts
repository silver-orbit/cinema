import type { AuthContext } from '@/common/auth';
import { ForbiddenException, UnauthorizedException } from '@repo/backend';
import type { HistoryScope } from '../model/orders.model';
import { lookupScope, type BookingLookupService } from './booking-lookup.service';

/**
 * Who may act on a finished order. A signed-in customer acts on their own orders; anyone else needs
 * a live lookup grant. The checkout cookie or a booking code alone proves nothing.
 */
export class BookingAccessService {
  constructor(private readonly lookup: BookingLookupService) {}

  async scope(auth: AuthContext | undefined, lookupToken: string | undefined) {
    if (auth) {
      if (auth.role !== 'customer') throw new ForbiddenException();
      return { userId: auth.userId } satisfies HistoryScope;
    }
    const grant = await this.lookup.grant(lookupToken);
    if (!grant) throw new UnauthorizedException({ message: 'Sign in or verify your email first' });
    return lookupScope(grant);
  }
}
