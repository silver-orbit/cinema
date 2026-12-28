import {
  listPublicCinemaConcessionsQuerySchema,
  toPublicCinemaConcessionDto,
} from '@/modules/cinemas/http/catalog-cinema-concessions.dto';
import {
  listCinemaConcessionsQuerySchema,
  toCinemaConcessionDto,
  upsertCinemaConcessionBodySchema,
} from '@/modules/concessions/http/cinema-concessions.dto';
import {
  CONCESSION_MAX_PRICE,
  type CinemaConcessionOffering,
  type PublicCinemaConcession,
} from '@/modules/concessions/model/concessions.model';
import { bearer, createTestApp, serve } from '@test/support/helpers';
import { describe, expect, it } from 'vitest';

const CINEMA_ID = '00000000-0000-4000-8000-000000000201';
const CONCESSION_ID = '00000000-0000-4000-8000-000000000101';

describe('cinema concessions DTO schemas and mappers', () => {
  it('accepts null, 0, and valid integer priceOverride on PUT while stripping unwhitelisted fields', () => {
    expect(
      upsertCinemaConcessionBodySchema.parse({
        active: true,
        priceOverride: null,
        cinemaId: CINEMA_ID,
        concessionId: CONCESSION_ID,
        effectivePrice: 99_000,
      }),
    ).toEqual({
      active: true,
      priceOverride: null,
    });

    expect(
      upsertCinemaConcessionBodySchema.parse({
        active: false,
        priceOverride: 0,
      }),
    ).toEqual({
      active: false,
      priceOverride: 0,
    });

    expect(
      upsertCinemaConcessionBodySchema.parse({
        active: true,
        priceOverride: CONCESSION_MAX_PRICE,
      }),
    ).toEqual({
      active: true,
      priceOverride: CONCESSION_MAX_PRICE,
    });
  });

  it.each([-1, -10_000, 12.5, Number.NaN, CONCESSION_MAX_PRICE + 1, '0', undefined])(
    'rejects invalid priceOverride %p on PUT',
    (invalidOverride) => {
      expect(
        upsertCinemaConcessionBodySchema.safeParse({
          active: true,
          priceOverride: invalidOverride,
        }).success,
      ).toBe(false);
    },
  );

  it('defaults pagination query for staff and public cinema concession endpoints', () => {
    expect(listCinemaConcessionsQuerySchema.parse({})).toEqual({ page: 1, limit: 20 });
    expect(listPublicCinemaConcessionsQuerySchema.parse({ page: '2', limit: '10' })).toEqual({
      page: 2,
      limit: 10,
    });
  });

  it('whitelists fields in toCinemaConcessionDto and toPublicCinemaConcessionDto without confusing 0 and null', () => {
    const date = new Date('2026-12-17T08:00:00.000Z');
    const offering = {
      cinemaId: CINEMA_ID,
      concessionId: CONCESSION_ID,
      code: 'CB-ZERO',
      name: 'Free Voucher Concession',
      description: null,
      imageUrl: null,
      catalogPrice: 50_000,
      priceOverride: 0,
      effectivePrice: 0,
      active: true,
      concessionStatus: 'active',
      createdAt: date,
      updatedAt: date,
      internalSecret: 'do-not-expose',
    } as CinemaConcessionOffering & { internalSecret: string };

    expect(toCinemaConcessionDto(offering)).toEqual({
      cinemaId: CINEMA_ID,
      concessionId: CONCESSION_ID,
      code: 'CB-ZERO',
      name: 'Free Voucher Concession',
      description: null,
      imageUrl: null,
      catalogPrice: 50_000,
      priceOverride: 0,
      effectivePrice: 0,
      active: true,
      concessionStatus: 'active',
      createdAt: '2026-12-17T08:00:00.000Z',
      updatedAt: '2026-12-17T08:00:00.000Z',
    });

    const publicItem = {
      id: CONCESSION_ID,
      code: 'CB-ZERO',
      name: 'Free Voucher Concession',
      description: null,
      imageUrl: null,
      effectivePrice: 0,
      priceOverride: 0,
      active: true,
    } as PublicCinemaConcession & { priceOverride: number; active: boolean };

    expect(toPublicCinemaConcessionDto(publicItem)).toEqual({
      id: CONCESSION_ID,
      code: 'CB-ZERO',
      name: 'Free Voucher Concession',
      description: null,
      imageUrl: null,
      effectivePrice: 0,
    });
  });
});

describe('cinema concessions HTTP route authentication and RBAC', () => {
  const originPromise = serve(createTestApp());

  it('returns 401 when unauthenticated on protected cinema concession routes', async () => {
    const origin = await originPromise;

    const listRes = await fetch(`${origin}/api/v1/admin/cinemas/${CINEMA_ID}/concessions`);
    expect(listRes.status).toBe(401);

    const getRes = await fetch(
      `${origin}/api/v1/admin/cinemas/${CINEMA_ID}/concessions/${CONCESSION_ID}`,
    );
    expect(getRes.status).toBe(401);

    const putRes = await fetch(
      `${origin}/api/v1/admin/cinemas/${CINEMA_ID}/concessions/${CONCESSION_ID}`,
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ active: true, priceOverride: null }),
      },
    );
    expect(putRes.status).toBe(401);

    const delRes = await fetch(
      `${origin}/api/v1/admin/cinemas/${CINEMA_ID}/concessions/${CONCESSION_ID}`,
      {
        method: 'DELETE',
      },
    );
    expect(delRes.status).toBe(401);
  });

  it('returns 403 when customer reads or when staff/manager attempts PUT or DELETE', async () => {
    const origin = await originPromise;
    const customerToken = await bearer('customer');
    const staffToken = await bearer('staff');
    const managerToken = await bearer('manager');

    const customerListRes = await fetch(`${origin}/api/v1/admin/cinemas/${CINEMA_ID}/concessions`, {
      headers: { authorization: customerToken },
    });
    expect(customerListRes.status).toBe(403);

    const staffPutRes = await fetch(
      `${origin}/api/v1/admin/cinemas/${CINEMA_ID}/concessions/${CONCESSION_ID}`,
      {
        method: 'PUT',
        headers: {
          authorization: staffToken,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ active: true, priceOverride: null }),
      },
    );
    expect(staffPutRes.status).toBe(403);

    const managerDeleteRes = await fetch(
      `${origin}/api/v1/admin/cinemas/${CINEMA_ID}/concessions/${CONCESSION_ID}`,
      {
        method: 'DELETE',
        headers: { authorization: managerToken },
      },
    );
    expect(managerDeleteRes.status).toBe(403);
  });

  it('allows unauthenticated access to public catalog route and validates path UUID', async () => {
    const origin = await originPromise;

    const invalidRes = await fetch(`${origin}/api/v1/catalog/cinemas/not-a-uuid/concessions`);
    expect(invalidRes.status).toBe(400);
    const body = (await invalidRes.json()) as { code: string };
    expect(body.code).toBe('VALIDATION');
  });
});
