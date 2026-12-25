import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import { lookupCounterOrder } from '@/api/generated/endpoints/orders/orders';
import { ErrorCode } from '@/api/generated/model';
import { staffRequest } from '@/features/staff/request-timeout';

export async function findOrder(typedCode: string) {
  const bookingCode = typedCode.replace(/[\s-]+/g, '');
  return (await lookupCounterOrder({ bookingCode }, staffRequest())).data;
}

/** Shared codes whose usual wording is written for customers at checkout. */
const COUNTER_MESSAGES: Record<string, string> = {
  [ErrorCode.VALIDATION]: 'Enter the 10-character booking code.',
  [ErrorCode.ORDERNOT_FOUND]: 'No order at this cinema matches this code.',
  [ErrorCode.ORDERINVALID_STATUS]: 'This order is not paid, or it was cancelled.',
};

export function counterErrorMessage(error: unknown) {
  if (!(error instanceof ApiError) || error.status === 0)
    return 'No response from server. Check the connection and try again.';
  return COUNTER_MESSAGES[error.code] ?? getErrorMessage(error);
}
