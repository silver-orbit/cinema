import { createPrivateKey, sign } from 'node:crypto';
import type { TestInfo } from '@playwright/test';

const TOKEN_LIFETIME_SECONDS = 60;

/** Settling a mock payment needs the service key of an isolated test stack. */
export function requireServiceKey(testInfo: TestInfo): void {
  if (process.env.E2E_SERVICE_PRIVATE_KEY) return;
  const reason = 'E2E_SERVICE_PRIVATE_KEY is required to settle mock payments';
  if (process.env.CI) throw new Error(reason);
  testInfo.skip(true, reason);
}

/** The token the API sends to Payment, signed with the key generated for this run. */
function paymentToken(): string {
  const key = createPrivateKey({
    key: Buffer.from(process.env.E2E_SERVICE_PRIVATE_KEY!, 'base64'),
    format: 'der',
    type: 'pkcs8',
  });
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const iat = Math.floor(Date.now() / 1000);
  const content = [
    part({ alg: 'EdDSA' }),
    part({
      iss: 'api',
      aud: 'payment',
      scope: 'payments:create',
      iat,
      exp: iat + TOKEN_LIFETIME_SECONDS,
    }),
  ].join('.');
  return `${content}.${sign(null, Buffer.from(content), key).toString('base64url')}`;
}

/** Plays the payment gateway: reports the mock payment as paid. */
export async function payMockCheckout(checkoutUrl: string): Promise<void> {
  const res = await fetch(`${checkoutUrl}/result`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${paymentToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'succeeded' }),
  });
  if (!res.ok) throw new Error(`Mock payment was not settled: HTTP ${res.status}`);
}
