import { describe, expect, it } from 'vitest';
import { ApiError } from '@/api/client';
import { getErrorMessage, messageForCode, toFieldErrors } from '@/api/errors';
import { setAppLanguage } from '@/i18n';

describe('getErrorMessage', () => {
  it('picks the message by error code', () => {
    expect(getErrorMessage(new ApiError(401, 'UNAUTHORIZED', 'Unauthorized'))).toBe(
      'Please sign in to continue.',
    );
  });

  it.each([
    ['AUTH.INVALID_CREDENTIALS', 'Incorrect email or password.'],
    ['AUTH.ACCOUNT_BANNED', 'This account has been locked. Contact support for help.'],
    ['AUTH.EMAIL_NOT_VERIFIED', 'Verify your email to continue.'],
    ['USER.NOT_FOUND', 'This user could not be found.'],
    ['USER.EMAIL_TAKEN', 'This email is already registered. Sign in instead.'],
    ['AUTH.OTP_RESEND_TOO_SOON', 'A code was sent recently. Wait a moment and try again.'],
    ['AUTH.GOOGLE_TOKEN_INVALID', 'Google sign-in failed. Please try again.'],
    ['AUTH.GOOGLE_EMAIL_NOT_VERIFIED', 'Your Google email is not verified.'],
    ['SERVICE_UNAVAILABLE', 'The service is temporarily unavailable. Please try again later.'],
  ])('maps %s to a user-facing message', (code, message) => {
    expect(getErrorMessage(new ApiError(400, code, 'raw'))).toBe(message);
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

  it('maps account security error codes', () => {
    expect(getErrorMessage(new ApiError(422, 'AUTH.CURRENT_PASSWORD_INVALID', 'Invalid'))).toBe(
      'Current password is incorrect.',
    );
    expect(getErrorMessage(new ApiError(422, 'AUTH.PASSWORD_UNCHANGED', 'Same'))).toBe(
      'New password must be different from your current password.',
    );
    expect(getErrorMessage(new ApiError(422, 'AUTH.PASSWORD_NOT_SET', 'Not set'))).toBe(
      'This account does not have a password yet. Use Forgot password to set one.',
    );
    expect(getErrorMessage(new ApiError(422, 'USER.EMAIL_UNCHANGED', 'Same email'))).toBe(
      'New email must be different from your current email.',
    );
    expect(getErrorMessage(new ApiError(404, 'AUTH.SESSION_NOT_FOUND', 'Gone'))).toBe(
      'This device session was already signed out.',
    );
    expect(
      getErrorMessage(new ApiError(422, 'AUTH.CANNOT_REVOKE_CURRENT_SESSION', 'Current')),
    ).toBe('Use Sign out to end your current session.');
  });

  it('maps admin user management error codes', () => {
    expect(getErrorMessage(new ApiError(422, 'USER.INVALID_CINEMA', 'Invalid'))).toBe(
      'Staff and manager accounts must be assigned to a cinema; admin and customer accounts cannot have one.',
    );
    expect(getErrorMessage(new ApiError(404, 'USER.CINEMA_NOT_FOUND', 'Missing'))).toBe(
      'The selected cinema does not exist or is closed.',
    );
    expect(getErrorMessage(new ApiError(422, 'USER.CANNOT_CHANGE_OWN_ROLE', 'Self role'))).toBe(
      'You cannot change your own role.',
    );
    expect(getErrorMessage(new ApiError(422, 'USER.CANNOT_BAN_SELF', 'Self ban'))).toBe(
      'You cannot ban your own account.',
    );
    expect(getErrorMessage(new ApiError(409, 'USER.ALREADY_BANNED', 'Already banned'))).toBe(
      'This user is already banned.',
    );
    expect(getErrorMessage(new ApiError(409, 'USER.ALREADY_ACTIVE', 'Already active'))).toBe(
      'This user is already active.',
    );
    expect(getErrorMessage(new ApiError(422, 'USER.LAST_ADMIN', 'Last admin'))).toBe(
      'At least one active admin account must remain.',
    );
  });

  it('maps order and payment error codes', () => {
    expect(getErrorMessage(new ApiError(404, 'ORDER.NOT_FOUND', 'Missing'))).toBe(
      'This order could not be found or belongs to another session.',
    );
    expect(getErrorMessage(new ApiError(409, 'ORDER.VERSION_CONFLICT', 'Conflict'))).toBe(
      'This order was updated elsewhere. Reloading your latest bill.',
    );
    expect(getErrorMessage(new ApiError(409, 'ORDER.PRICE_CHANGED', 'Price changed'))).toBe(
      'Prices changed since this bill was created. We reloaded your updated bill. Please review the new total before paying.',
    );
    expect(getErrorMessage(new ApiError(409, 'ORDER.INVALID_STATUS', 'Invalid status'))).toBe(
      'This order can no longer be changed or paid in its current status. Reloading your bill.',
    );
    expect(getErrorMessage(new ApiError(409, 'ORDER.EXPIRED', 'Expired'))).toBe(
      'This reservation has expired. Reloading your order status.',
    );
    expect(getErrorMessage(new ApiError(409, 'ORDER.PAYMENT_EXPIRED', 'Payment expired'))).toBe(
      'Checkout has closed. Reloading your order status.',
    );
    expect(getErrorMessage(new ApiError(422, 'ORDER.SALES_CLOSED', 'Closed'))).toBe(
      'Ticket sales for this screening have closed.',
    );
    expect(getErrorMessage(new ApiError(422, 'ORDER.INVALID_TOTAL', 'Zero total'))).toBe(
      'Check your bill. Online payment requires a total between 1 and 10,000,000 VND.',
    );
    expect(getErrorMessage(new ApiError(503, 'PAYMENT.PROVIDER_UNAVAILABLE', 'Down'))).toBe(
      'The service is temporarily unavailable. Please try again later.',
    );
    expect(getErrorMessage(new ApiError(504, 'PAYMENT.PROVIDER_TIMEOUT', 'Timeout'))).toBe(
      'The payment gateway timed out. Refresh your order status before trying again.',
    );
    expect(getErrorMessage(new ApiError(504, 'GATEWAY_TIMEOUT', 'Timeout'))).toBe(
      'The payment gateway timed out. Refresh your order status before trying again.',
    );
  });

  it('returns localized Vietnamese error messages including 429 retry seconds and fallback', async () => {
    await setAppLanguage('vi');

    expect(getErrorMessage(new ApiError(0, 'NETWORK_ERROR', 'raw'))).toBe(
      'Không thể kết nối đến máy chủ. Vui lòng kiểm tra kết nối mạng và thử lại.',
    );
    expect(getErrorMessage(new ApiError(401, 'UNAUTHORIZED', 'raw'))).toBe(
      'Vui lòng đăng nhập để tiếp tục.',
    );
    expect(getErrorMessage(new ApiError(400, 'AUTH.INVALID_CREDENTIALS', 'raw'))).toBe(
      'Email hoặc mật khẩu không đúng.',
    );
    expect(getErrorMessage(new ApiError(409, 'ORDER.EXPIRED', 'raw'))).toBe(
      'Thời gian giữ ghế đã hết hạn. Đang tải lại trạng thái đơn hàng.',
    );
    expect(getErrorMessage(new ApiError(404, 'REFUND.NOT_FOUND', 'raw'))).toBe(
      'Không tìm thấy yêu cầu hoàn tiền này.',
    );
    expect(
      getErrorMessage(new ApiError(429, 'TOO_MANY_REQUESTS', 'Slow down', [], undefined, 1)),
    ).toBe('Quá nhiều yêu cầu. Vui lòng thử lại sau 1 giây.');
    expect(
      getErrorMessage(new ApiError(429, 'TOO_MANY_REQUESTS', 'Slow down', [], undefined, 45)),
    ).toBe('Quá nhiều yêu cầu. Vui lòng thử lại sau 45 giây.');
    expect(getErrorMessage(new ApiError(429, 'TOO_MANY_REQUESTS', 'Slow down'))).toBe(
      'Quá nhiều yêu cầu. Vui lòng đợi một lát rồi thử lại.',
    );
    expect(getErrorMessage(new Error('unexpected'))).toBe('Đã xảy ra lỗi. Vui lòng thử lại.');
    expect(messageForCode('ORDER.CANCELLATION_CLOSED')).toBe(
      'Đã quá thời hạn hủy đơn. Đang tải lại đơn hàng của bạn.',
    );
    expect(messageForCode('UNKNOWN_CODE')).toBeUndefined();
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
