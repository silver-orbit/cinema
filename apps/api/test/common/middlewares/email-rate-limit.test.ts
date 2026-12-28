import type { Request } from 'express';
import { describe, expect, it } from 'vitest';
import { emailKey } from '@/common/middlewares';

const from = (ip: string, body?: unknown) => emailKey({ ip, body } as Request);

describe('emailKey', () => {
  it('counts one email together from any address, however it is typed', () => {
    const key = from('203.0.113.1', { email: 'an@example.com' });
    expect(from('203.0.113.2', { email: '  An@Example.com ' })).toBe(key);
    expect(from('203.0.113.1', { email: 'binh@example.com' })).not.toBe(key);
    expect(key).not.toContain('an@example.com');
  });

  it('counts by address when no email was sent', () => {
    for (const body of [undefined, {}, { email: 1 }, { email: '  ' }])
      expect(from('203.0.113.1', body)).toBe('203.0.113.1');
  });
});
