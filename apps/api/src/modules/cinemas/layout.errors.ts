import { AppException } from '@repo/backend';

export const LAYOUT_ERROR_HTTP_STATUS = {
  'LAYOUT.NOT_FOUND': 404,
  'LAYOUT.ROOM_NOT_FOUND': 404,
  'LAYOUT.DRAFT_NOT_FOUND': 404,
  'LAYOUT.DRAFT_EXISTS': 409,
  'LAYOUT.CHANGED': 409,
  'LAYOUT.INVALID_GRID': 422,
  'LAYOUT.CLOSED': 409,
  'LAYOUT.INVALID_SEAT': 422,
  'LAYOUT.EMPTY': 422,
} as const;

export type LayoutErrorCode = keyof typeof LAYOUT_ERROR_HTTP_STATUS;

export class LayoutException extends AppException {
  constructor(
    readonly code: LayoutErrorCode,
    message: string,
    field?: string,
    cause?: unknown,
  ) {
    super(message, {
      details: field ? [{ field, message, code }] : undefined,
      cause,
    });
  }
}
