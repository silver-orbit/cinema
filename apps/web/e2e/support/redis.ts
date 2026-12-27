import { createClient } from 'redis';

/**
 * Test-only helper: clears the API rate-limit counters (orders, auth, OTP, lookup)
 * so repeated runs stay under their caps. No-op without
 * E2E_REDIS_URL.
 */
export async function resetRateLimits(): Promise<void> {
  const url = process.env.E2E_REDIS_URL;
  if (!url) return;
  if (process.env.E2E_ISOLATED_REDIS !== '1') {
    throw new Error(
      'Use a dedicated Redis instance for the test stack and set E2E_ISOLATED_REDIS=1 before clearing rate limits.',
    );
  }
  const client = createClient({ url });
  await client.connect();
  try {
    for await (const keys of client.scanIterator({ MATCH: 'api:rl:*', COUNT: 100 })) {
      if (keys.length > 0) await client.del(keys);
    }
  } finally {
    await client.disconnect();
  }
}
