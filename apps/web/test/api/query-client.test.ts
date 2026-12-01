import { describe, expect, it } from 'vitest';
import { ApiError } from '@/api/client';
import { createQueryClient } from '@/api/query-client';

const retry = createQueryClient().getDefaultOptions().queries?.retry as (
  failureCount: number,
  error: Error,
) => boolean;

describe('createQueryClient', () => {
  it('does not retry client errors', () => {
    expect(retry(0, new ApiError(404, 'NOT_FOUND', 'Not found'))).toBe(false);
  });

  it('retries server and network errors once', () => {
    expect(retry(0, new ApiError(503, 'SERVICE_UNAVAILABLE', 'Down'))).toBe(true);
    expect(retry(1, new ApiError(0, 'NETWORK_ERROR', 'Offline'))).toBe(false);
  });
});
