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
