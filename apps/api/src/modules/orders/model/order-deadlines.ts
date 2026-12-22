import { PAYMENT_GRACE_MINUTES, RECONCILIATION_MINUTES } from '@/common/booking-time';

export const TIMING_POLICY = { LEGACY: 'legacy', STANDARD: 'standard' } as const;
export type TimingPolicy = (typeof TIMING_POLICY)[keyof typeof TIMING_POLICY];

export function holdAfterCheckoutMinutes(policy: TimingPolicy) {
  return RECONCILIATION_MINUTES + (policy === TIMING_POLICY.STANDARD ? PAYMENT_GRACE_MINUTES : 0);
}

export function providerDeadline(policy: TimingPolicy, holdExpiresAt: Date) {
  if (policy !== TIMING_POLICY.STANDARD) return undefined;
  return new Date(holdExpiresAt.getTime() - RECONCILIATION_MINUTES * 60_000);
}
