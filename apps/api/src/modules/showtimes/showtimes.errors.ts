import { AppException } from '@repo/backend';

export const SHOWTIME_ERROR_HTTP_STATUS = {
  'SHOWTIME.NOT_FOUND': 404,
  'SHOWTIME.ROOM_NOT_FOUND': 404,
  'SHOWTIME.VERSION_NOT_FOUND': 404,
  'SHOWTIME.DUPLICATE_START': 409,
  'SHOWTIME.SCHEDULE_CONFLICT': 409,
  'SHOWTIME.INVALID_STATUS': 409,
  'SHOWTIME.SALES_LOCKED': 409,
  'SHOWTIME.ALREADY_STARTED': 409,
  'SHOWTIME.HAS_BOOKINGS': 409,
  'SHOWTIME.INVALID_TIME': 422,
  'SHOWTIME.INVALID_ROOM': 422,
  'SHOWTIME.INVALID_VERSION': 422,
  'SHOWTIME.FORMAT_MISMATCH': 422,
  'SHOWTIME.MISSING_PRICE': 422,
} as const;

export class ShowtimeException extends AppException {
  constructor(
    readonly code: keyof typeof SHOWTIME_ERROR_HTTP_STATUS,
    message: string,
    field?: string,
    cause?: unknown,
  ) {
    super(message, { cause, details: field ? [{ field, message, code }] : undefined });
  }
}

type Failure = { index: number; error: ShowtimeException };

class BatchException extends AppException {
  readonly code: ShowtimeException['code'];
  constructor(
    readonly first: ShowtimeException,
    failures: Failure[],
    ids?: string[],
  ) {
    super('No screenings were changed.', {
      details: failures.map(({ index, error }) => {
        const { message, code } = error;
        const field =
          error.details?.[0]?.field ??
          (code === 'SHOWTIME.ROOM_NOT_FOUND' ? 'roomId' : 'movieVersionId');
        return {
          code,
          message,
          field: ids ? `ids.${index}` : `items.${index}.${field}`,
          ...(ids && SHOWTIME_ERROR_HTTP_STATUS[code] !== 404 ? { resourceId: ids[index] } : {}),
        };
      }),
    });
    this.code = first.code;
  }
}

export class ScreeningFailures {
  private readonly failures: Failure[] = [];
  constructor(private readonly ids?: string[]) {}
  add(index: number, error: unknown) {
    if (!(error instanceof ShowtimeException)) throw error;
    this.failures.push({ index, error });
  }
  requireIds(rows: ReadonlyMap<string, unknown>) {
    this.ids?.forEach((id, i) => {
      if (!rows.has(id))
        this.add(i, new ShowtimeException('SHOWTIME.NOT_FOUND', 'Screening not found'));
    });
    this.check();
  }
  check() {
    const sorted = this.failures.sort((a, b) => a.index - b.index);
    if (!sorted.length) return;
    const missing = sorted.filter((f) => SHOWTIME_ERROR_HTTP_STATUS[f.error.code] === 404);
    const first =
      missing[0] ??
      sorted.find((f) => SHOWTIME_ERROR_HTTP_STATUS[f.error.code] === 422) ??
      sorted[0]!;
    throw new BatchException(first.error, missing.length ? missing : sorted, this.ids);
  }
}

// Preserve the original single-resource error, including the absence of a field.
export async function singleScreening<T>(batch: Promise<T[]>) {
  try {
    return (await batch)[0]!;
  } catch (error) {
    if (error instanceof BatchException) throw error.first;
    if (error instanceof ShowtimeException && error.details?.[0]?.field === 'items.0.startAt')
      throw new ShowtimeException(error.code, error.message, 'startAt', error.cause);
    throw error;
  }
}

export function orderedRows<T extends { id: string }>(
  ids: string[],
  rows: T[],
  failures: ScreeningFailures,
  missing: ShowtimeException,
) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  ids.forEach((id, i) => {
    if (!byId.has(id)) failures.add(i, missing);
  });
  failures.check();
  return ids.map((id) => byId.get(id)!);
}
