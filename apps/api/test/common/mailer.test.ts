import { generateKeyPairSync, randomUUID } from 'node:crypto';
import {
  GatewayTimeoutException,
  ServiceCallException,
  ServiceUnavailableException,
  type ServiceClient,
  type ServiceRequest,
} from '@repo/backend';
import { ErrorResponse } from '@repo/contracts';
import { compactVerify, decodeJwt } from 'jose';
import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { MailerService } from '@/common/mail';
import { ConfigService } from '@/config';
import { createFakeMailer } from '../fakes/mailer';
import { testEnv } from '../helpers';

const keys = generateKeyPairSync('ed25519');
const config = {
  baseUrl: 'http://notification:3002/api/v1',
  timeoutMs: 3000,
  servicePrivateKey: keys.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'),
};
const silent = pino({ level: 'silent' });

function recordingClient(id = randomUUID()) {
  const requests: ServiceRequest[] = [];
  const client: ServiceClient = async (schema, req) => {
    requests.push(req);
    return schema.parse({ id });
  };
  return { client, requests, id };
}

async function verifyBearer(req: ServiceRequest | undefined) {
  const headers = req?.headers as Record<string, unknown> | undefined;
  const token = String(headers?.Authorization).replace(/^Bearer\s+/i, '');
  await compactVerify(token, keys.publicKey, { algorithms: ['EdDSA'] });
  return decodeJwt(token);
}

describe('MailerService', () => {
  it('posts to /emails with the payload, a signed Ed25519 token and the request id', async () => {
    const { client, requests, id } = recordingClient();
    const mailer = new MailerService(config, silent, client);

    const result = await mailer.send({
      template: 'email-verification',
      to: 'user@cinema.local',
      data: { fullName: 'Nguyen Van A', code: '482910', expiresInMinutes: 10 },
      idempotencyKey: 'verify-1',
      requestId: 'req-abc',
    });

    expect(result).toEqual({ id });
    expect(requests[0]).toMatchObject({
      method: 'POST',
      url: '/emails',
      requestId: 'req-abc',
      data: {
        template: 'email-verification',
        to: 'user@cinema.local',
        idempotencyKey: 'verify-1',
        data: { fullName: 'Nguyen Van A', code: '482910', expiresInMinutes: 10 },
      },
    });
    expect(await verifyBearer(requests[0])).toMatchObject({
      iss: 'api',
      aud: 'notification',
      scope: 'emails:send',
    });
  });

  it('signs a new token for every request', async () => {
    const { client, requests } = recordingClient();
    const mailer = new MailerService(config, silent, client);
    const input = {
      template: 'password-reset' as const,
      to: 'user@cinema.local',
      data: { fullName: 'An', code: '123456', expiresInMinutes: 10 },
    };

    await mailer.send({ ...input, idempotencyKey: 'reset-1' });
    await mailer.send({ ...input, idempotencyKey: 'reset-2' });

    expect(requests).toHaveLength(2);
    await verifyBearer(requests[0]);
    await verifyBearer(requests[1]);
  });

  it.each([
    { label: 'timeout', error: new GatewayTimeoutException() },
    { label: 'unreachable service', error: new ServiceUnavailableException() },
    {
      label: 'error envelope',
      error: new ServiceCallException(
        400,
        new ErrorResponse('VALIDATION', 'Validation failed'),
        new Error('400'),
      ),
    },
  ])('logs a $label without throwing or logging the OTP code', async ({ error }) => {
    const client: ServiceClient = async () => {
      throw error;
    };
    const errorSpy = vi.fn();
    const logger = { error: errorSpy } as unknown as pino.Logger;
    const mailer = new MailerService(config, logger, client);

    const result = await mailer.send({
      template: 'email-change',
      to: 'new@cinema.local',
      data: { fullName: 'An', code: '999111', expiresInMinutes: 10 },
      idempotencyKey: 'change-1',
      requestId: 'req-err',
    });

    expect(result).toBeUndefined();
    expect(errorSpy).toHaveBeenCalledTimes(1);
    const [meta] = errorSpy.mock.calls[0] as [Record<string, unknown>, string];
    expect(meta).toMatchObject({
      err: error,
      template: 'email-change',
      idempotencyKey: 'change-1',
      requestId: 'req-err',
    });
    expect(JSON.stringify(meta)).not.toContain('999111');
  });

  it('reads the notification URL and timeout from config', () => {
    const notification = new ConfigService(testEnv()).notification;

    expect(notification.baseUrl).toBe('http://localhost:3002/api/v1');
    expect(notification.timeoutMs).toBe(5000);
  });

  it('records sends in the fake mailer', async () => {
    const fake = createFakeMailer();
    const result = await fake.send({
      template: 'email-verification',
      to: 'a@cinema.local',
      data: { fullName: 'A', code: '111111', expiresInMinutes: 10 },
      idempotencyKey: 'k-1',
    });

    expect(fake.sent).toEqual([expect.objectContaining({ id: result?.id, to: 'a@cinema.local' })]);
  });
});
