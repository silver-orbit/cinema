import { createHash, timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  PAYMENT_EVENT_SKEW_SECONDS,
  paymentEventHeadersSchema,
  paymentEventSchema,
  signPaymentEvent,
  type CallbackKeys,
  type PaymentEvent,
  type PaymentEventAck,
} from '@repo/backend';

type VerificationResult =
  { ok: true; event: PaymentEvent } | { ok: false; status: 400 | 401; reason: string };

function verifyPaymentEventCallback(
  headers: IncomingHttpHeaders,
  rawBody: Buffer,
  keys: CallbackKeys,
  nowSeconds: number,
): VerificationResult {
  const normalized: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (typeof value === 'string') normalized[key.toLowerCase()] = value;
    else if (Array.isArray(value) && value.length === 1) normalized[key.toLowerCase()] = value[0];
  }

  const parsedHeaders = paymentEventHeadersSchema.safeParse(normalized);
  if (!parsedHeaders.success) return { ok: false, status: 401, reason: 'invalid_headers' };

  const headerValues = parsedHeaders.data;
  const keyMatch =
    timingSafeEqual(
      createHash('sha256').update(headerValues['x-api-key'], 'utf8').digest(),
      createHash('sha256').update(keys.apiKey, 'utf8').digest(),
    ) && headerValues['x-api-key'].length === keys.apiKey.length;
  if (!keyMatch) return { ok: false, status: 401, reason: 'invalid_api_key' };

  const timestamp = Number(headerValues['x-timestamp']);
  if (
    !Number.isSafeInteger(timestamp) ||
    Math.abs(nowSeconds - timestamp) > PAYMENT_EVENT_SKEW_SECONDS
  ) {
    return { ok: false, status: 401, reason: 'timestamp_skew' };
  }

  const expected = Buffer.from(
    signPaymentEvent(keys.secret, headerValues['x-timestamp'], headerValues['x-event-id'], rawBody),
    'hex',
  );
  const actual = Buffer.from(headerValues['x-signature'], 'hex');
  if (expected.length !== 32 || actual.length !== 32 || !timingSafeEqual(actual, expected)) {
    return { ok: false, status: 401, reason: 'invalid_signature' };
  }

  let decoded: unknown;
  try {
    decoded = JSON.parse(rawBody.toString('utf8'));
  } catch {
    return { ok: false, status: 400, reason: 'invalid_payload' };
  }

  const parsedEvent = paymentEventSchema.safeParse(decoded);
  if (!parsedEvent.success) return { ok: false, status: 400, reason: 'invalid_payload' };
  if (parsedEvent.data.eventId !== headerValues['x-event-id']) {
    return { ok: false, status: 400, reason: 'event_id_mismatch' };
  }
  return { ok: true, event: parsedEvent.data };
}

export type RecordedCoreRequest = {
  readonly headers: IncomingHttpHeaders;
  readonly rawBody: Buffer;
  readonly event: PaymentEvent | null;
};

export type FakeCoreDirective =
  | { kind: 'ack'; outcome?: PaymentEventAck['outcome']; eventIdOverride?: string }
  | { kind: 'timeout_after_accept'; delayMs: number; outcome?: PaymentEventAck['outcome'] }
  | { kind: 'timeout_before_accept'; delayMs: number }
  | { kind: 'http_error'; status: number; code?: string; retryAfter?: string }
  | { kind: 'malformed_200'; rawText: string };

export type StoredCoreEvent = {
  readonly rawBodyHex: string;
  readonly event: PaymentEvent;
  readonly outcome: PaymentEventAck['outcome'];
};

export type FakeCoreServer = {
  readonly url: string;
  readonly keys: CallbackKeys;
  readonly requests: RecordedCoreRequest[];
  readonly processedEvents: Map<string, StoredCoreEvent>;
  enqueue(...directives: FakeCoreDirective[]): void;
  setDefaultOutcome(outcome: PaymentEventAck['outcome']): void;
  setNowSeconds(clock: () => number): void;
  close(): Promise<void>;
};

export async function startFakeCoreServer(
  keys: CallbackKeys = {
    apiKey: 'fake-core-callback-key-000001',
    secret: 'fake-core-callback-secret-0000000001',
  },
): Promise<FakeCoreServer> {
  const requests: RecordedCoreRequest[] = [];
  const processedEvents = new Map<string, StoredCoreEvent>();
  const queue: FakeCoreDirective[] = [];
  let defaultOutcome: PaymentEventAck['outcome'] = 'applied';
  let nowSeconds: () => number = () => Math.floor(Date.now() / 1000);

  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks);

      if (req.method !== 'POST' || req.url !== '/api/v1/internal/payment-events') {
        requests.push({ headers: req.headers, rawBody, event: null });
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            success: false,
            code: 'NOT_FOUND',
            message: 'Route not found',
            timestamp: new Date().toISOString(),
          }),
        );
        return;
      }

      const verified = verifyPaymentEventCallback(req.headers, rawBody, keys, nowSeconds());

      if (!verified.ok) {
        requests.push({ headers: req.headers, rawBody, event: null });
        res.writeHead(verified.status, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            success: false,
            code: verified.status === 401 ? 'UNAUTHORIZED' : 'VALIDATION',
            message: verified.reason,
            timestamp: new Date().toISOString(),
          }),
        );
        return;
      }

      requests.push({ headers: req.headers, rawBody, event: verified.event });
      const directive = queue.shift();

      if (directive?.kind === 'timeout_before_accept') {
        const timer = setTimeout(() => {
          if (!res.destroyed) res.destroy();
        }, directive.delayMs);
        timer.unref?.();
        res.on('close', () => {
          clearTimeout(timer);
          req.socket.destroy();
        });
        return;
      }

      if (directive?.kind === 'http_error') {
        const headers: Record<string, string> = {
          'content-type': 'application/json',
          connection: 'close',
        };
        if (directive.retryAfter) headers['retry-after'] = directive.retryAfter;
        res.writeHead(directive.status, headers);
        res.end(
          JSON.stringify({
            success: false,
            code: directive.code ?? 'ERROR',
            message: 'Simulated Core error',
            timestamp: new Date().toISOString(),
          }),
        );
        return;
      }

      if (directive?.kind === 'malformed_200') {
        res.writeHead(200, { 'content-type': 'application/json', connection: 'close' });
        res.end(directive.rawText);
        return;
      }

      const existing = processedEvents.get(verified.event.eventId);
      const rawBodyHex = rawBody.toString('hex');
      if (existing && existing.rawBodyHex !== rawBodyHex) {
        res.writeHead(409, { 'content-type': 'application/json', connection: 'close' });
        res.end(
          JSON.stringify({
            success: false,
            code: 'PAYMENT.EVENT_CONFLICT',
            message: 'Conflicting payload for existing eventId',
            timestamp: new Date().toISOString(),
          }),
        );
        return;
      }

      const duplicate = Boolean(existing);
      const outcome =
        existing?.outcome ??
        (directive?.kind === 'ack' || directive?.kind === 'timeout_after_accept'
          ? (directive.outcome ?? defaultOutcome)
          : defaultOutcome);

      if (!existing) {
        processedEvents.set(verified.event.eventId, {
          rawBodyHex,
          event: verified.event,
          outcome,
        });
      }

      if (directive?.kind === 'timeout_after_accept') {
        const timer = setTimeout(() => {
          if (!res.destroyed) res.destroy();
        }, directive.delayMs);
        timer.unref?.();
        res.on('close', () => {
          clearTimeout(timer);
          req.socket.destroy();
        });
        return;
      }

      const ackEventId =
        directive?.kind === 'ack' && directive.eventIdOverride
          ? directive.eventIdOverride
          : verified.event.eventId;

      res.writeHead(200, { 'content-type': 'application/json', connection: 'close' });
      res.end(
        JSON.stringify({
          success: true,
          message: 'OK',
          data: {
            eventId: ackEventId,
            outcome,
            duplicate,
          },
          timestamp: new Date().toISOString(),
        }),
      );
    });
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}/api/v1/internal/payment-events`,
    keys,
    requests,
    processedEvents,
    enqueue(...directives) {
      queue.push(...directives);
    },
    setDefaultOutcome(outcome) {
      defaultOutcome = outcome;
    },
    setNowSeconds(clock) {
      nowSeconds = clock;
    },
    async close() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
