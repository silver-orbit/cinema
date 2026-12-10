import { describe, expect, it } from 'vitest';
import { ApiError } from '@/api/client';
import { getErrorMessage, toFieldErrors } from '@/api/errors';

describe('getErrorMessage', () => {
  it('picks the message by error code', () => {
    expect(getErrorMessage(new ApiError(401, 'UNAUTHORIZED', 'Unauthorized'))).toBe(
      'Please sign in to continue.',
    );
  });

  it('falls back for unknown codes and non-API errors', () => {
    const fallback = 'Something went wrong. Please try again.';
    expect(getErrorMessage(new ApiError(500, 'INTERNAL', 'Boom'))).toBe(fallback);
    expect(getErrorMessage(new Error('boom'))).toBe(fallback);
  });

  it('includes Retry-After seconds on 429 when available, otherwise falls back to generic retry', () => {
    expect(
      getErrorMessage(new ApiError(429, 'TOO_MANY_REQUESTS', 'Slow down', [], undefined, 45)),
    ).toBe('Too many requests. Try again in 45 seconds.');
    expect(
      getErrorMessage(new ApiError(429, 'TOO_MANY_REQUESTS', 'Slow down', [], undefined, 1)),
    ).toBe('Too many requests. Try again in 1 second.');
    expect(getErrorMessage(new ApiError(429, 'TOO_MANY_REQUESTS', 'Slow down'))).toBe(
      'Too many requests. Wait a moment and try again.',
    );
  });

  it('maps OTP and service unavailable error codes', () => {
    expect(getErrorMessage(new ApiError(422, 'AUTH.OTP_INVALID', 'Invalid'))).toBe(
      'The code is invalid or expired. Please try again.',
    );
    expect(getErrorMessage(new ApiError(422, 'AUTH.OTP_ATTEMPTS_EXCEEDED', 'Exceeded'))).toBe(
      'Too many incorrect attempts. Request a new code and try again.',
    );
    expect(getErrorMessage(new ApiError(503, 'SERVICE_UNAVAILABLE', 'Down'))).toBe(
      'The service is temporarily unavailable. Please try again later.',
    );
  });
});

describe('toFieldErrors', () => {
  it('maps field errors and keeps the first message per field', () => {
    const error = new ApiError(400, 'VALIDATION', 'Validation failed', [
      { field: 'email', message: 'Invalid email' },
      { field: 'email', message: 'Too long' },
      { message: 'Form level error' },
    ]);

    expect(toFieldErrors(error)).toEqual({ email: 'Invalid email' });
  });

  it('returns an empty object for other errors', () => {
    expect(toFieldErrors(new Error('boom'))).toEqual({});
  });
});
