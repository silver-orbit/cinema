import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api/client';
import {
  formatTicketCode,
  generateIdempotencyKey,
  getTicketResendErrorMessage,
  resendOrderTickets,
} from '@/features/tickets';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ticket-format & tickets.api', () => {
  it('formats 16-character ticket codes into 4-character groups', () => {
    expect(formatTicketCode('ABCDEFGHJKLMNPQR')).toBe('ABCD EFGH JKLM NPQR');
    expect(formatTicketCode('7KDMP3RXN8TVW2HF')).toBe('7KDM P3RX N8TV W2HF');
  });

  it('generates distinct lowercase UUID v4 idempotency keys', () => {
    const first = generateIdempotencyKey();
    const second = generateIdempotencyKey();
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(second).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(first).not.toBe(second);
  });

  it('maps resend error statuses cleanly including timeout, 429, 401/403, 404, and 409', () => {
    expect(getTicketResendErrorMessage(new ApiError(401, 'UNAUTHORIZED', 'Unauthorized'))).toMatch(
      /no longer has permission/i,
    );
    expect(getTicketResendErrorMessage(new ApiError(403, 'FORBIDDEN', 'Forbidden'))).toMatch(
      /no longer has permission/i,
    );
    expect(getTicketResendErrorMessage(new ApiError(404, 'ORDER.NOT_FOUND', 'Not found'))).toMatch(
      /could not be found/i,
    );
    expect(getTicketResendErrorMessage(new ApiError(408, 'TIMEOUT', 'Timeout'))).toMatch(
      /timed out/i,
    );
    expect(getTicketResendErrorMessage(new ApiError(409, 'CONFLICT', 'Conflict'))).toMatch(
      /cannot be resent/i,
    );
    expect(
      getTicketResendErrorMessage(
        new ApiError(429, 'TOO_MANY_REQUESTS', 'Too many', [], undefined, 30),
      ),
    ).toBe('Too many requests. Try again in 30 seconds.');
  });

  it('calls POST /orders/:id/tickets/resend with lowercase Idempotency-Key header and no destination email body', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      json(
        {
          success: true,
          data: { requestId: '99999999-9999-4999-8999-999999999999' },
        },
        202,
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const key = 'A1B2C3D4-E5F6-4789-ABCD-EF0123456789';
    const res = await resendOrderTickets('e9a25399-ca49-4b36-aebd-74aebcb21181', key);

    expect(res.data.requestId).toBe('99999999-9999-4999-8999-999999999999');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/orders/e9a25399-ca49-4b36-aebd-74aebcb21181/tickets/resend');
    expect(init.method).toBe('POST');
    expect(init.body).toBeUndefined();
    expect((init.headers as Headers).get('Idempotency-Key')).toBe(key.toLowerCase());
  });
});
