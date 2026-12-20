import { createHash, randomBytes } from 'node:crypto';
import type { CreateOrder } from '@repo/contracts';
import type { OrderOwner } from '../model/orders.model';

const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export function newGuestSession() {
  return randomBytes(32).toString('base64url');
}
export function guestOwner(token: string): Extract<OrderOwner, { userId: null }> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error('Invalid guest session');
  return { userId: null, guestSessionHash: digest(token) };
}
export function newBookingCode() {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  return Array.from(randomBytes(10), (byte) => alphabet[byte % alphabet.length]).join('');
}

/** Hash the normalized initial selection, independent of later edits and catalog prices. */
export function orderRequestHash(input: CreateOrder) {
  return digest(
    JSON.stringify({
      showtimeId: input.showtimeId,
      seatIds: [...input.seatIds].sort(),
      concessions: input.concessions
        .map(({ concessionId, quantity }) => ({ concessionId, quantity }))
        .sort((a, b) => a.concessionId.localeCompare(b.concessionId)),
      contact: { name: input.contact.name, email: input.contact.email },
    }),
  );
}
