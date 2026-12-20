import type { AdminSeatsController } from '@/modules/cinemas/http/admin-seats.controller';
import { adminSeatsRoutes } from '@/modules/cinemas/http/admin-seats.routes';
import { updateSeatStatusBodySchema } from '@/modules/cinemas/http/seats.dto';
import { describe, expect, it } from 'vitest';

describe('Seats HTTP contract & routes', () => {
  it('accepts only active/inactive status and rejects structural edits', () => {
    expect(updateSeatStatusBodySchema.safeParse({ status: 'inactive' }).success).toBe(true);
    expect(updateSeatStatusBodySchema.safeParse({ status: 'active' }).success).toBe(true);
    expect(updateSeatStatusBodySchema.safeParse({ status: 'inactive', x: 1 }).success).toBe(false);
    expect(updateSeatStatusBodySchema.safeParse({ status: 'inactive', width: 2 }).success).toBe(
      false,
    );
    expect(
      updateSeatStatusBodySchema.safeParse({ status: 'inactive', rowLabel: 'B' }).success,
    ).toBe(false);
    expect(updateSeatStatusBodySchema.safeParse({ status: 'broken' }).success).toBe(false);
  });

  it('declares expected access and error statuses in routes', () => {
    const seatRoute = adminSeatsRoutes({} as AdminSeatsController).routes.find(
      (route) => route.operationId === 'updateSeatStatus',
    );
    expect(seatRoute).toMatchObject({
      method: 'patch',
      path: '/:id/status',
      access: { mode: 'authenticated', permission: 'seats:manage' },
      errors: [404, 409],
    });
  });
});
