import type { BookingLookup, VerifyBookingLookup } from '@repo/contracts';
import type { Db } from '@repo/backend/database';
import { createHash, randomUUID } from 'node:crypto';
import type { HistoryScope } from '../model/orders.model';
import type { OrdersRepository } from '../model/orders.repository';
import type { BookingLookupMailer, BookingLookupOtp } from './orders.ports';
import type { BookingLookupGrant, BookingLookupSessions } from '../model/booking-lookup.model';

/** OTP key for an email: never the address itself, so Redis keys carry no personal data. */
export function lookupSubject(email: string) {
  return createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
}

export function lookupScope(grant: BookingLookupGrant): HistoryScope {
  return { guestEmail: grant.email, bookingCode: grant.bookingCode };
}

/**
 * Guest booking lookup by email and OTP (#224). The request step answers the same way whether or
 * not the email has orders: the resend cooldown applies to every email, but a new code is issued
 * and sent only when there is something to find. A request that matches nothing keeps the code the
 * guest may still have. Sending runs in the background so the response time does not reveal it.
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
    const subject = lookupSubject(email);
    const scope = { guestEmail: email, bookingCode: bookingCode ?? null };
    const found = await this.db.transaction((trx) => this.orders.with(trx).anyInScope(scope), {
      readOnly: true,
    });
    if (!found) {
      await this.otp.holdCooldown(subject);
      return;
    }
    const code = await this.otp.issue(subject, bookingCode);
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

  /** Consumes the code and opens a 10-minute grant to read, resend and cancel bookings of this email. */
  async verify({ email, code }: VerifyBookingLookup) {
    const bookingCode = await this.otp.verify(lookupSubject(email), code);
    return this.sessions.create({ email, bookingCode: bookingCode || null });
  }

  async end(token: string | undefined) {
    if (token) await this.sessions.end(token);
  }

  /** Undefined when the cookie is missing, expired or unknown. */
  grant(token: string | undefined) {
    return token ? this.sessions.find(token) : Promise.resolve(undefined);
  }
}
