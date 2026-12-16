import { AppException } from '@repo/backend';

export const PRICING_ERROR_HTTP_STATUS = { 'PRICING.NO_MATCH': 422 } as const;

export class MissingPriceException extends AppException {
  readonly code = 'PRICING.NO_MATCH';
  constructor(seatTypeCode: string) {
    super(`No base price for seat type ${seatTypeCode}`, {
      details: [{ field: 'seatTypeCode', message: seatTypeCode, code: 'PRICING.NO_MATCH' }],
    });
  }
}
