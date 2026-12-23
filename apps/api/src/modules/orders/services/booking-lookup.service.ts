import type { BookingLookup, VerifyBookingLookup } from '@repo/contracts';
import type { Db } from '@repo/backend/database';
import { createHash, randomUUID } from 'node:crypto';
import type { HistoryScope } from '../model/orders.model';
import type { OrdersRepository } from '../model/orders.repository';
import type {
  BookingLookupGrant,
  BookingLookupMailer,
  BookingLookupOtp,
  BookingLookupSessions,
} from './orders.ports';

/** OTP key for an email: never the address itself, so Redis keys carry no personal data. */
export function lookupSubject(email: string) {
  return createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
}

export function lookupScope(grant: BookingLookupGrant): HistoryScope {
  return { guestEmail: grant.email, bookingCode: grant.bookingCode };
}

/**
 * Guest booking lookup by email and OTP (#224). The request step answers the same way whether or
 * not the email has orders: it always issues a code, so the resend cooldown applies to every email,
 * but only sends the email when there is something to find. Sending runs in the background so the
 * response time does not reveal it either.
 */
export class BookingLookupService {
  constructor(
    private readonly db: Db,
    private readonly orders: OrdersRepository,
    private readonly otp: BookingLookupOtp,
    private readonly mailer: BookingLookupMailer,
    private readonly sessions: BookingLookupSessions,
  ) {}

  async request({ email, bookingCode }: BookingLookup, requestId?: string): Promise<void> {
    const code = await this.otp.issue(lookupSubject(email), bookingCode);
    const scope = { guestEmail: email, bookingCode: bookingCode ?? null };
    const found = await this.db.transaction((trx) => this.orders.with(trx).anyInScope(scope), {
      readOnly: true,
    });
    if (!found) return;
    // The client logs failures without the code; the guest can ask again after the cooldown.
    void this.mailer
      .send({
        template: 'booking-lookup-otp',
        to: email,
        data: { code, expiresInMinutes: this.otp.ttlMinutes },
        idempotencyKey: randomUUID(),
        requestId,
      })
      .catch(() => undefined);
  }

  /** Consumes the code and opens a 10-minute read-only grant for this email. */
  async verify({ email, code }: VerifyBookingLookup) {
    const bookingCode = await this.otp.verify(lookupSubject(email), code);
    return this.sessions.create({ email, bookingCode: bookingCode || null });
  }

  /** Undefined when the cookie is missing, expired or unknown. */
  grant(token: string | undefined) {
    return token ? this.sessions.find(token) : Promise.resolve(undefined);
  }
}
