import { ApiError } from '@/api/client';
import type { Request } from './schedule';

export const scenarios = {
  success: 'Success',
  invalid: '400 · Invalid input',
  missing: '404 · Not found',
  conflict: '409 · Schedule conflict',
  price: '422 · Missing price',
  booked: '409 · Seats held, reconciling or sold',
  timeout: 'Lost response',
};

export async function submitFixture(request: Request, scenario: keyof typeof scenarios) {
  const creating = request.action === 'create';
  const ids = creating ? request.body.items.map(() => crypto.randomUUID()) : request.body.ids;
  await new Promise((resolve) => setTimeout(resolve, 250));
  if (scenario === 'timeout') throw new TypeError('Connection lost');
  if (scenario !== 'success') {
    const [status, message] = scenarios[scenario].split(' · ');
    const code = {
      invalid: 'VALIDATION',
      missing: 'NOT_FOUND',
      conflict: 'SCHEDULE_CONFLICT',
      price: 'MISSING_PRICE',
      booked: 'HAS_BOOKINGS',
    }[scenario];
    throw new ApiError(
      Number(status),
      `SHOWTIME.${code}`,
      message,
      ids.slice(0, 2).map((id, i) => ({
        field: creating ? `items.${i}.startAt` : `ids.${i}`,
        resourceId: creating ? undefined : id,
        message,
      })),
    );
  }
  return { success: true, data: { ids }, timestamp: new Date().toISOString() };
}
