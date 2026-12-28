import { generateKeyPairSync, randomUUID } from 'node:crypto';
import {
  createErrorHandler,
  GatewayTimeoutException,
  readBearerToken,
  requireServiceToken,
  sendEmailBodySchema,
  ServiceCallException,
  ServiceUnavailableException,
  type SendEmailBody,
} from '@repo/backend';
import { ErrorResponse, REQUEST_ID_HEADER, SuccessResponse } from '@repo/contracts';
import express from 'express';
import pino from 'pino';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@/config';
import { NotificationClient } from '@/clients';
import { serve, testEnv } from '@test/support/helpers';

type CapturedCall = {
  body: SendEmailBody;
  requestId: string | undefined;
  token: string | undefined;
};

type ServerBehavior = 'ok' | 'slow' | 'validation-error' | 'bad-gateway';

const keys = generateKeyPairSync('ed25519');
const privateKeyBase64 = keys.privateKey
  .export({ type: 'pkcs8', format: 'der' })
  .toString('base64');
const silentLogger = pino({ level: 'silent' });

let baseUrl = '';
let behavior: ServerBehavior = 'ok';
let responseId = randomUUID();
const captured: CapturedCall[] = [];

beforeAll(async () => {
  const app = express();
  app.use(express.json());

  app.post(
    '/api/v1/internal/emails',
    requireServiceToken({
      audience: 'notification',
      scope: 'emails:send',
      trustedKeys: { api: keys.publicKey },
    }),
    async (req, res) => {
      if (behavior === 'slow') {
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      if (behavior === 'validation-error') {
        res
          .status(400)
          .json(new ErrorResponse('VALIDATION', 'Validation failed', undefined, 'req-err'));
        return;
      }
      if (behavior === 'bad-gateway') {
        res.status(502).type('text/html').send('<html>Bad Gateway</html>');
        return;
      }

      const body = sendEmailBodySchema.parse(req.body);
      captured.push({
        body,
        requestId: req.header(REQUEST_ID_HEADER),
        token: readBearerToken(req),
      });
      res.status(202).json(SuccessResponse.of({ id: responseId }));
    },
  );

  app.use(createErrorHandler());
  baseUrl = `${await serve(app)}/api/v1`;
});

beforeEach(() => {
  behavior = 'ok';
  responseId = randomUUID();
  captured.length = 0;
});

describe('NotificationClient', () => {
  it('posts to /internal/emails with a valid Ed25519 service token, body and x-request-id', async () => {
    const client = new NotificationClient(
      { baseUrl, timeoutMs: 3000, servicePrivateKey: privateKeyBase64 },
      silentLogger,
    );

    const result = await client.send({
      template: 'email-verification',
      to: 'User@Cinema.Local',
      data: { fullName: 'Nguyen Van A', code: '482910', expiresInMinutes: 10 },
      idempotencyKey: 'verify-1',
      requestId: 'req-abc',
    });

    expect(result).toEqual({ id: responseId });
    expect(captured).toHaveLength(1);
    expect(captured[0]).toMatchObject({
      requestId: 'req-abc',
      body: {
        template: 'email-verification',
        to: 'user@cinema.local',
        idempotencyKey: 'verify-1',
        data: { fullName: 'Nguyen Van A', code: '482910', expiresInMinutes: 10 },
      },
    });
    expect(captured[0]?.token).toBeTruthy();
  });

  it('signs a bearer token on every request', async () => {
    const client = new NotificationClient(
      { baseUrl, timeoutMs: 3000, servicePrivateKey: privateKeyBase64 },
      silentLogger,
    );

    await client.send({
      template: 'password-reset',
      to: 'an@cinema.local',
      data: { fullName: 'An', code: '111222', expiresInMinutes: 10 },
      idempotencyKey: 'reset-1',
    });
    await client.send({
      template: 'email-change',
      to: 'new@cinema.local',
      data: { fullName: 'An', code: '333444', expiresInMinutes: 10 },
      idempotencyKey: 'change-1',
    });

    expect(captured).toHaveLength(2);
    expect(captured[0]?.token).toBeTruthy();
    expect(captured[1]?.token).toBeTruthy();
  });

  it.each<{
    label: string;
    mode: ServerBehavior | 'unreachable';
    expectedError: new (...args: never[]) => Error;
  }>([
    { label: 'timeout', mode: 'slow', expectedError: GatewayTimeoutException },
    { label: 'error envelope', mode: 'validation-error', expectedError: ServiceCallException },
    { label: 'HTML 502 response', mode: 'bad-gateway', expectedError: ServiceUnavailableException },
    {
      label: 'unreachable notification service',
      mode: 'unreachable',
      expectedError: ServiceUnavailableException,
    },
  ])('logs $label without throwing or leaking the OTP code', async ({ mode, expectedError }) => {
    const targetUrl = mode === 'unreachable' ? 'http://127.0.0.1:1/api/v1' : baseUrl;
    if (mode !== 'unreachable') {
      behavior = mode;
    }

    const errorSpy = vi.fn();
    const logger = { error: errorSpy } as unknown as pino.Logger;
    const client = new NotificationClient(
      {
        baseUrl: targetUrl,
        timeoutMs: mode === 'slow' ? 50 : 3000,
        servicePrivateKey: privateKeyBase64,
      },
      logger,
    );

    const result = await client.send({
      template: 'email-change',
      to: 'new@cinema.local',
      data: { fullName: 'An', code: '999111', expiresInMinutes: 10 },
      idempotencyKey: 'change-err-1',
      requestId: 'req-err',
    });

    expect(result).toBeUndefined();
    expect(errorSpy).toHaveBeenCalledTimes(1);
    const [meta] = errorSpy.mock.calls[0] as [Record<string, unknown>, string];
    expect(meta.reason).toBe(expectedError.name);
    expect(meta).not.toHaveProperty('err');
    expect(meta).toMatchObject({
      template: 'email-change',
      requestId: 'req-err',
    });
    expect(JSON.stringify(meta)).not.toContain('999111');
  });

  it('reads default notification URL and timeout from ConfigService', () => {
    const notification = new ConfigService(testEnv()).notification;

    expect(notification.baseUrl).toBe('http://localhost:3002/api/v1');
    expect(notification.timeoutMs).toBe(5000);
  });
});
