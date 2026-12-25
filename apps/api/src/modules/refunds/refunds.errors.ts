import { AppException } from '@repo/backend';

export const REFUND_ERROR_HTTP_STATUS = {
  'REFUND.NOT_FOUND': 404,
  'REFUND.INVALID_STATUS': 409,
  'REFUND.ACCOUNT_CHANGED': 409,
  'REFUND.TRANSFER_NOTE_MISMATCH': 422,
} as const;
export type RefundErrorCode = keyof typeof REFUND_ERROR_HTTP_STATUS;

export class RefundException extends AppException {
  constructor(
    readonly code: RefundErrorCode,
    message: string,
  ) {
    super(message);
  }
}
