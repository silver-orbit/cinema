import { createClient } from 'redis';

/**
 * Test-only helper: clears the guest order rate-limit counters so repeated
 * suite runs stay under the 10-creates-per-5-min IP cap. No-op without
 * E2E_REDIS_URL.
 */
export async function resetOrderRateLimits(): Promise<void> {
  const url = process.env.E2E_REDIS_URL;
  if (!url) return;
  const client = createClient({ url });
  await client.connect();
  try {
    for await (const keys of client.scanIterator({ MATCH: 'api:rl:orders-*', COUNT: 100 })) {
      if (keys.length > 0) await client.del(keys);
    }
  } finally {
    await client.disconnect();
  }
}
