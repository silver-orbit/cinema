import type { PaymentEventAck } from '@repo/backend';
import type { RelayCompletion } from '@/model/relay.repository';

export const RELAY_BACKOFF_SECONDS = [2, 5, 10, 20, 60, 300, 900] as const;
export const MAX_RELAY_ATTEMPTS = RELAY_BACKOFF_SECONDS.length + 1;

const MAX_INTERVAL_SECONDS = RELAY_BACKOFF_SECONDS[RELAY_BACKOFF_SECONDS.length - 1];

export type RelaySendResult =
  | {
      kind: 'ack';
      ack: PaymentEventAck;
    }
  | {
      kind: 'error';
      error: string;
      retryable: boolean;
      retryAfterSeconds?: number;
    };

export function isRetryableCallbackStatus(httpStatus: number): boolean {
  return httpStatus === 408 || httpStatus === 429 || httpStatus >= 500;
}

export function parseRetryAfterSeconds(
  headerValue: string | null | undefined,
  nowMs = Date.now(),
): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  if (!trimmed) return undefined;

  const seconds = /^\d+$/.test(trimmed)
    ? Number(trimmed)
    : Math.ceil((Date.parse(trimmed) - nowMs) / 1000);

  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(seconds, MAX_INTERVAL_SECONDS);
  }
  return undefined;
}

export function resolveRelayOutcome(
  attempt: number,
  result: RelaySendResult,
  backoffSchedule: readonly number[] = RELAY_BACKOFF_SECONDS,
): RelayCompletion {
  if (result.kind === 'ack') {
    return {
      status: 'relayed',
      outcome: result.ack.outcome,
      reconciliationReason: result.ack.outcome === 'review' ? 'core_review' : null,
    };
  }

  const normalizedError = result.error.trim() || 'callback_failed';
  const scheduledBackoff =
    result.retryable && attempt >= 1 ? backoffSchedule[attempt - 1] : undefined;

  if (scheduledBackoff !== undefined) {
    return {
      status: 'pending',
      delaySeconds: Math.max(scheduledBackoff, result.retryAfterSeconds ?? 0),
      lastError: normalizedError,
    };
  }

  return {
    status: 'failed',
    lastError: normalizedError,
    reconciliationReason: normalizedError,
  };
}
