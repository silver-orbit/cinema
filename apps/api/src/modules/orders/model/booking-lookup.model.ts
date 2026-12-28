/** What a verified lookup may read: guest orders of this email, optionally one booking code. */
export type BookingLookupGrant = { email: string; bookingCode: string | null };

/** Short-lived grants after a guest verified their email by OTP. */
export interface BookingLookupSessions {
  readonly ttlSeconds: number;
  create(grant: BookingLookupGrant): Promise<{ token: string; expiresAt: Date }>;
  find(token: string): Promise<BookingLookupGrant | undefined>;
  end(token: string): Promise<void>;
}
