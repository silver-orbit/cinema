import { createHash } from 'node:crypto';
import type { PaymentProvider } from '@/model/payments.model';
import { formatPayosDescription } from './payos/payos.mapper';

/** The bank transfer content of an attempt, rebuilt from its saved payment code. */
export function transferNoteOf(provider: PaymentProvider, paymentCode: string | null) {
  if (paymentCode === null) return null;
  return provider === 'payos'
    ? formatPayosDescription(Number(paymentCode))
    : mockTransferNote(paymentCode);
}

/** Mock money has no bank receipt; this note lets staff refunds be tried without PayOS. */
function mockTransferNote(paymentCode: string) {
  const digest = createHash('sha256').update(paymentCode).digest();
  return formatPayosDescription(digest.readUInt32BE(0));
}
