import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import { lookupCounterOrder } from '@/api/generated/endpoints/orders/orders';
import { ErrorCode } from '@/api/generated/model';
import { staffRequest } from '@/features/staff/request-timeout';
import { i18n, tKey } from '@/i18n';

export async function findOrder(typedCode: string) {
  const bookingCode = typedCode.replace(/[\s-]+/g, '');
  return (await lookupCounterOrder({ bookingCode }, staffRequest())).data;
}

/** Shared codes whose usual wording is written for customers at checkout. */
const COUNTER_MESSAGES: Record<string, string | undefined> = {
  [ErrorCode.VALIDATION]: tKey('Enter the 10-character booking code.', 'staff'),
  [ErrorCode.ORDERNOT_FOUND]: tKey('No order at this cinema matches this code.', 'staff'),
  [ErrorCode.ORDERINVALID_STATUS]: tKey('This order is not paid, or it was cancelled.', 'staff'),
};

export function counterErrorMessage(error: unknown) {
  if (!(error instanceof ApiError) || error.status === 0)
    return i18n.t('No response from server. Check the connection and try again.', { ns: 'staff' });
  const message = COUNTER_MESSAGES[error.code];
  return message ? i18n.t(message, { ns: 'staff' }) : getErrorMessage(error);
}
