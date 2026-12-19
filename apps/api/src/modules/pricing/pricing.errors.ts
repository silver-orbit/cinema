import { AppException } from '@repo/backend';

export const PRICE_LIST_ERROR_CODE = {
  NOT_FOUND: 'PRICE_LIST.NOT_FOUND',
  CINEMA_NOT_FOUND: 'PRICE_LIST.CINEMA_NOT_FOUND',
  SEAT_TYPE_NOT_FOUND: 'PRICE_LIST.SEAT_TYPE_NOT_FOUND',
  INVALID_DATES: 'PRICE_LIST.INVALID_DATES',
  OVERLAP: 'PRICE_LIST.OVERLAP',
  IN_USE: 'PRICE_LIST.IN_USE',
} as const;

export type PriceListErrorCode = (typeof PRICE_LIST_ERROR_CODE)[keyof typeof PRICE_LIST_ERROR_CODE];

export const PRICING_ERROR_HTTP_STATUS = {
  'PRICING.NO_MATCH': 422,
  [PRICE_LIST_ERROR_CODE.NOT_FOUND]: 404,
  [PRICE_LIST_ERROR_CODE.CINEMA_NOT_FOUND]: 404,
  [PRICE_LIST_ERROR_CODE.SEAT_TYPE_NOT_FOUND]: 404,
  [PRICE_LIST_ERROR_CODE.INVALID_DATES]: 422,
  [PRICE_LIST_ERROR_CODE.OVERLAP]: 409,
  [PRICE_LIST_ERROR_CODE.IN_USE]: 409,
} as const;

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
