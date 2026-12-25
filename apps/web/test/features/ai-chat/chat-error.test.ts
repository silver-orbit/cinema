import { describe, expect, it } from 'vitest';
import { ApiError } from '@/api/client';
import { chatErrorMessage } from '@/features/ai-chat/chat-error';

const limited = (seconds?: number) =>
  chatErrorMessage(new ApiError(429, 'TOO_MANY_REQUESTS', '', [], undefined, seconds));

describe('chatErrorMessage', () => {
  it.each([
    [1, '1 second '],
    [40, '40 seconds '],
    [61, '2 minutes'],
    [3599, '60 minutes'],
    [3600, '1 hour.'],
    [18_001, '6 hours.'],
  ])('tells how long to wait after a limit of %i seconds', (seconds, wait) => {
    expect(limited(seconds)).toContain(wait);
  });

  it('asks to come back later when the time is unknown', () => {
    expect(limited()).toContain('try again later');
  });

  it('separates a rejected question from a broken answer', () => {
    expect(chatErrorMessage(new ApiError(503, 'SERVICE_UNAVAILABLE', ''))).toContain(
      'not available',
    );
    expect(chatErrorMessage(new ApiError(401, 'UNAUTHORIZED', ''))).toContain('sign in');
    expect(chatErrorMessage(new Error('The answer took too long.'))).toContain('interrupted');
  });
});
