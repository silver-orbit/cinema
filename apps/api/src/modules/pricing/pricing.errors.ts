import { AppException } from '@repo/backend';

export const PRICING_ERROR_HTTP_STATUS = {
  'PRICING.NO_MATCH': 422,
  'PRICE_LIST.NOT_FOUND': 404,
  'PRICE_LIST.CINEMA_NOT_FOUND': 404,
  'PRICE_LIST.SEAT_TYPE_NOT_FOUND': 404,
  'PRICE_LIST.INVALID_DATES': 422,
  'PRICE_LIST.OVERLAP': 409,
  'PRICE_LIST.IN_USE': 409,
} as const;
export type PriceListErrorCode = Extract<
  keyof typeof PRICING_ERROR_HTTP_STATUS,
  `PRICE_LIST.${string}`
>;

export class MissingPriceException extends AppException {
  readonly code = 'PRICING.NO_MATCH';
  constructor(seatTypeCode: string) {
    super(`No base price for seat type ${seatTypeCode}`, {
      details: [{ field: 'seatTypeCode', message: seatTypeCode, code: 'PRICING.NO_MATCH' }],
    });
  }
}

export class PriceListException extends AppException {
  constructor(
    readonly code: PriceListErrorCode,
    message: string,
    /** Several fields when all of them need fixing, such as unknown seat types. */
    field?: string | readonly string[],
    cause?: unknown,
  ) {
    const fields = field === undefined ? [] : typeof field === 'string' ? [field] : field;
    super(message, {
      details: fields.length ? fields.map((name) => ({ field: name, message, code })) : undefined,
      cause,
    });
  }
}
