import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import pino from 'pino';
import { afterEach, describe, expect, it } from 'vitest';
import type { PaymentEvent } from '@repo/backend';
import { buildCallbackUrl, envSchema, resolveCallbackConfig } from '@/config';
import type { RelayClaim, RelayCompletion, RelayRepository } from '@/model/relay.repository';
import { CoreCallbackSender } from '@/services/callback.sender';
import {
  MAX_RELAY_ATTEMPTS,
  RELAY_BACKOFF_SECONDS,
  isRetryableCallbackStatus,
  parseRetryAfterSeconds,
  resolveRelayOutcome,
} from '@/services/relay.policy';
import { RelayService } from '@/services/relay.service';
import { startFakeCoreServer, type FakeCoreServer } from '../fakes/core-callback-server';
import { TEST_API_SERVICE_PUBLIC_KEY } from '../helpers';

function makePaymentEvent(
  overrides: Partial<Extract<PaymentEvent, { status: 'succeeded' }>> = {},
): PaymentEvent {
  return {
    eventId: randomUUID(),
    paymentId: randomUUID(),
    orderId: randomUUID(),
    status: 'succeeded',
    amount: 230_000,
    currency: 'VND',
    occurredAt: '2026-12-21T12:06:30.000Z',
    ...overrides,
  };
}

describe('Callback configuration & URL safety', () => {
  const baseEnv = {
    NODE_ENV: 'test',
    PAYMENT_PROVIDER: 'mock',
    DATABASE_URL: 'postgres://payment:payment@localhost:5432/cinema_test',
    API_SERVICE_PUBLIC_KEY: TEST_API_SERVICE_PUBLIC_KEY,
  };

  it('rejects credentials, query strings, or fragments in CORE_URL and buildCallbackUrl', () => {
    for (const badUrl of [
      'http://user:secret@localhost:3000/api/v1',
      'http://localhost:3000/api/v1?apiKey=secret-in-url',
      'http://localhost:3000/api/v1#secret-fragment',
    ]) {
      expect(envSchema.safeParse({ ...baseEnv, CORE_URL: badUrl }).success).toBe(false);
      expect(() => buildCallbackUrl(badUrl)).toThrow(/must not contain credentials/);
    }
  });

  it('requires both callback credentials together and ensures lease exceeds HTTP timeout', () => {
    expect(
      envSchema.safeParse({
        ...baseEnv,
        PAYMENT_CALLBACK_KEY: 'test-callback-key-000000001',
      }).success,
    ).toBe(false);

    expect(
      envSchema.safeParse({
        ...baseEnv,
        PAYMENT_CALLBACK_SECRET: 'test-callback-secret-0000000000001',
      }).success,
    ).toBe(false);

    expect(
      envSchema.safeParse({
        ...baseEnv,
        PAYMENT_CALLBACK_KEY: 'test-callback-key-000000001',
        PAYMENT_CALLBACK_SECRET: 'test-callback-secret-0000000000001',
        PAYMENT_CALLBACK_TIMEOUT_MS: '20000',
        PAYMENT_RELAY_LEASE_SECONDS: '15',
      }).success,
    ).toBe(false);

    const valid = envSchema.parse({
      ...baseEnv,
      CORE_URL: 'http://localhost:3000/api/v1/',
      PAYMENT_CALLBACK_KEY: 'test-callback-key-000000001',
      PAYMENT_CALLBACK_SECRET: 'test-callback-secret-0000000000001',
    });
    expect(resolveCallbackConfig(valid)).toMatchObject({
      url: 'http://localhost:3000/api/v1/internal/payment-events',
      timeoutMs: 5000,
      leaseSeconds: 20,
      intervalMs: 1000,
    });
  });
});

describe('Relay retry policy', () => {
  it('follows the 2s..15m backoff schedule, honors Retry-After, and fails after exhausting attempts', () => {
    expect(RELAY_BACKOFF_SECONDS).toEqual([2, 5, 10, 20, 60, 300, 900]);
    expect(MAX_RELAY_ATTEMPTS).toBe(8);

    for (let attempt = 1; attempt <= RELAY_BACKOFF_SECONDS.length; attempt++) {
      expect(
        resolveRelayOutcome(attempt, {
          kind: 'error',
          error: 'callback_timeout',
          retryable: true,
        }),
      ).toEqual({
        status: 'pending',
        delaySeconds: RELAY_BACKOFF_SECONDS[attempt - 1],
        lastError: 'callback_timeout',
      });
    }

    expect(
      resolveRelayOutcome(1, {
        kind: 'error',
        error: 'callback_http_429',
        retryable: true,
        retryAfterSeconds: 45,
      }),
    ).toEqual({
      status: 'pending',
      delaySeconds: 45,
      lastError: 'callback_http_429',
    });

    expect(
      resolveRelayOutcome(MAX_RELAY_ATTEMPTS, {
        kind: 'error',
        error: 'callback_http_503',
        retryable: true,
      }),
    ).toEqual({
      status: 'failed',
      lastError: 'callback_http_503',
      reconciliationReason: 'callback_http_503',
    });
  });

  it('stops immediately on non-retryable errors and opens reconciliation only for review or failed', () => {
    expect(isRetryableCallbackStatus(408)).toBe(true);
    expect(isRetryableCallbackStatus(429)).toBe(true);
    expect(isRetryableCallbackStatus(503)).toBe(true);
    expect(isRetryableCallbackStatus(400)).toBe(false);
    expect(isRetryableCallbackStatus(401)).toBe(false);
    expect(isRetryableCallbackStatus(409)).toBe(false);

    expect(
      resolveRelayOutcome(1, {
        kind: 'error',
        error: 'callback_event_conflict',
        retryable: false,
      }),
    ).toEqual({
      status: 'failed',
      lastError: 'callback_event_conflict',
      reconciliationReason: 'callback_event_conflict',
    });

    const eventId = randomUUID();
    expect(
      resolveRelayOutcome(1, {
        kind: 'ack',
        ack: { eventId, outcome: 'applied', duplicate: false },
      }),
    ).toEqual({
      status: 'relayed',
      outcome: 'applied',
      reconciliationReason: null,
    });

    // Core returns this money itself; a case here could make an admin return it twice.
    expect(
      resolveRelayOutcome(1, {
        kind: 'ack',
        ack: { eventId, outcome: 'refund_pending', duplicate: false },
      }),
    ).toEqual({
      status: 'relayed',
      outcome: 'refund_pending',
      reconciliationReason: null,
    });

    expect(
      resolveRelayOutcome(1, {
        kind: 'ack',
        ack: { eventId, outcome: 'review', duplicate: false },
      }),
    ).toEqual({
      status: 'relayed',
      outcome: 'review',
      reconciliationReason: 'core_review',
    });
  });

  it('parses Retry-After delta seconds and HTTP dates safely', () => {
    const nowMs = Date.parse('2026-12-21T12:00:00.000Z');
    expect(parseRetryAfterSeconds('30', nowMs)).toBe(30);
    expect(parseRetryAfterSeconds('Mon, 21 Dec 2026 12:01:15 GMT', nowMs)).toBe(75);
    expect(parseRetryAfterSeconds('0', nowMs)).toBeUndefined();
    expect(parseRetryAfterSeconds('invalid', nowMs)).toBeUndefined();
  });
});

describe('CoreCallbackSender & RelayService', () => {
  let fakeCore: FakeCoreServer | null = null;

  afterEach(async () => {
    await fakeCore?.close();
    fakeCore = null;
  });

  it('re-signs each attempt with current timestamp, preserves raw body bytes, and redacts secrets from logs', async () => {
    fakeCore = await startFakeCoreServer();
    let currentSeconds = 1_797_854_790;
    fakeCore.setNowSeconds(() => currentSeconds);

    const logLines: string[] = [];
    const logger = pino(
      { level: 'debug' },
      new Writable({
        write(chunk, _encoding, cb) {
          logLines.push(String(chunk));
          cb();
        },
      }),
    );

    const sender = new CoreCallbackSender(
      {
        url: fakeCore.url,
        keys: fakeCore.keys,
        timeoutMs: 800,
      },
      logger,
      () => new Date(currentSeconds * 1000),
    );

    const sampleEvent = makePaymentEvent();

    fakeCore.enqueue(
      { kind: 'timeout_after_accept', delayMs: 5000 },
      { kind: 'ack', eventIdOverride: randomUUID() },
      { kind: 'ack' },
    );

    const first = await sender.send(sampleEvent);
    expect(first).toEqual({
      kind: 'error',
      error: 'callback_timeout',
      retryable: true,
    });

    currentSeconds += 5;
    const second = await sender.send(sampleEvent);
    expect(second).toEqual({
      kind: 'error',
      error: 'ack_event_id_mismatch',
      retryable: true,
    });

    currentSeconds += 10;
    const third = await sender.send(sampleEvent);
    expect(third).toEqual({
      kind: 'ack',
      ack: {
        eventId: sampleEvent.eventId,
        outcome: 'applied',
        duplicate: true,
      },
    });

    expect(fakeCore.requests).toHaveLength(3);
    expect(fakeCore.processedEvents.size).toBe(1);
    expect(fakeCore.requests[1]!.rawBody.equals(fakeCore.requests[0]!.rawBody)).toBe(true);
    expect(fakeCore.requests[2]!.rawBody.equals(fakeCore.requests[0]!.rawBody)).toBe(true);
    expect(fakeCore.requests[0]!.headers['x-timestamp']).toBe('1797854790');
    expect(fakeCore.requests[1]!.headers['x-timestamp']).toBe('1797854795');
    expect(fakeCore.requests[2]!.headers['x-timestamp']).toBe('1797854805');
    expect(fakeCore.requests[1]!.headers['x-signature']).not.toBe(
      fakeCore.requests[0]!.headers['x-signature'],
    );

    const combinedLogs = logLines.join('\n');
    expect(combinedLogs).not.toContain(fakeCore.keys.apiKey);
    expect(combinedLogs).not.toContain(fakeCore.keys.secret);
    expect(combinedLogs).not.toContain(String(fakeCore.requests[0]!.headers['x-signature']));
    expect(combinedLogs).not.toContain('"occurredAt"');
  });

  it('classifies 409 PAYMENT.EVENT_CONFLICT, 429 Retry-After, and malformed 200 responses', async () => {
    fakeCore = await startFakeCoreServer();
    const sender = new CoreCallbackSender({
      url: fakeCore.url,
      keys: fakeCore.keys,
      timeoutMs: 1000,
    });
    const sampleEvent = makePaymentEvent();

    fakeCore.enqueue(
      { kind: 'malformed_200', rawText: 'not-json' },
      { kind: 'http_error', status: 429, retryAfter: '17' },
      { kind: 'http_error', status: 409, code: 'PAYMENT.EVENT_CONFLICT' },
    );

    expect(await sender.send(sampleEvent)).toEqual({
      kind: 'error',
      error: 'invalid_ack',
      retryable: true,
    });

    expect(await sender.send(sampleEvent)).toEqual({
      kind: 'error',
      error: 'callback_http_429',
      retryable: true,
      retryAfterSeconds: 17,
    });

    expect(await sender.send(sampleEvent)).toEqual({
      kind: 'error',
      error: 'callback_event_conflict',
      retryable: false,
      retryAfterSeconds: undefined,
    });
  });

  it('logs only IDs when Core returns a payment, since no reconciliation case shows it', async () => {
    const event = makePaymentEvent();
    const claims: RelayClaim[] = [{ event, attempt: 1 }];
    const repository = {
      claim: async () => claims.shift(),
      complete: async () => true,
    } as unknown as RelayRepository;
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk: Buffer, _encoding, done) {
        lines.push(chunk.toString());
        done();
      },
    });
    const worker = new RelayService(
      repository,
      {
        send: async ({ eventId }) => ({
          kind: 'ack',
          ack: { eventId, outcome: 'refund_pending', duplicate: false },
        }),
      },
      pino({ base: null, timestamp: false }, stream),
    );

    await worker.runBatch();
    const { eventId, paymentId, orderId } = event;
    expect(lines.map((line) => JSON.parse(line) as unknown)).toEqual([
      { level: 30, eventId, paymentId, orderId, msg: 'Core will return this payment in full' },
    ]);
  });

  it('drains queued claims through RelayService using injected repository and sender', async () => {
    const sampleEvent = makePaymentEvent();
    const claims: RelayClaim[] = [{ event: sampleEvent, attempt: 1 }];
    const completions: { claim: RelayClaim; completion: RelayCompletion }[] = [];

    const fakeRepo = {
      async claim() {
        return claims.shift();
      },
      async complete(claim: RelayClaim, completion: RelayCompletion) {
        completions.push({ claim, completion });
        return true;
      },
    } as unknown as RelayRepository;

    const worker = new RelayService(fakeRepo, {
      async send(event) {
        return {
          kind: 'ack',
          ack: { eventId: event.eventId, outcome: 'review', duplicate: false },
        };
      },
    });

    await worker.runBatch();
    expect(completions).toEqual([
      {
        claim: { event: sampleEvent, attempt: 1 },
        completion: {
          status: 'relayed',
          outcome: 'review',
          reconciliationReason: 'core_review',
        },
      },
    ]);
  });
});
