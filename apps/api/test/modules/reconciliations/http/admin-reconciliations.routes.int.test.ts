import { createApp } from '@/app';
import { composeApi, type createAppModule } from '@/app.module';
import { AccessTokenService } from '@/common/auth';
import { AuditLogsRepository } from '@/modules/audit-logs/model/audit-logs.repository';
import { TmdbClient } from '@/modules/movies';
import {
  createLogger,
  GatewayTimeoutException,
  ReconciliationAlreadyClosedException,
  ReconciliationNotFoundException,
  ServiceUnavailableException,
  type CloseReconciliationBody,
  type PaymentAttempt,
  type ReconciliationCase,
  type ReconciliationCasesQuery,
  type ReconciliationDetailDto,
} from '@repo/backend';
import type { Page } from '@repo/contracts';
import { useTestDb } from '@test/support/database';
import { seedPaidOrder } from '@test/support/factories/orders';
import { signInAs } from '@test/support/factories/sessions';
import { testConfig, testEnv } from '@test/support/helpers';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { db } = useTestDb();
const config = testConfig();
const RECONCILIATIONS_BASE = '/api/v1/admin/reconciliations';
const ORDERS_BASE = '/api/v1/admin/orders';

const listAttempts = vi.fn<(orderId: string, requestId?: string) => Promise<PaymentAttempt[]>>();
const listReconciliations =
  vi.fn<
    (query: ReconciliationCasesQuery, requestId?: string) => Promise<Page<ReconciliationCase>>
  >();
const getReconciliation =
  vi.fn<(id: string, requestId?: string) => Promise<ReconciliationDetailDto>>();
const closeReconciliation =
  vi.fn<
    (
      id: string,
      body: CloseReconciliationBody,
      requestId?: string,
    ) => Promise<ReconciliationDetailDto>
  >();

function createReconciliationApp() {
  const logger = createLogger(testEnv(), 'api');
  const module = composeApi({
    db,
    accessTokens: new AccessTokenService(config.auth.jwt),
    otp: {} as never,
    mailer: {} as never,
    payments: {
      createLink: vi.fn(),
      cancel: vi.fn(),
      listAttempts,
      transferNotes: vi.fn(),
      listReconciliations,
      getReconciliation,
      closeReconciliation,
    },
    chats: {
      open: vi.fn(),
      isReady: vi.fn(),
      list: vi.fn(),
      get: vi.fn(),
      rename: vi.fn(),
      delete: vi.fn(),
    },
    chatQuota: { take: vi.fn(), giveBack: vi.fn() },
    tmdb: new TmdbClient(config.tmdb),
    http: { allowedOrigins: config.app.corsOrigins },
    lookupSessions: {
      ttlSeconds: 600,
      create: vi.fn(),
      find: vi.fn(),
      end: vi.fn(),
    },
  });
  return createApp(config, logger, module as unknown as ReturnType<typeof createAppModule>);
}

function makeCase(overrides: Partial<ReconciliationCase> = {}): ReconciliationCase {
  return {
    id: randomUUID(),
    eventId: randomUUID(),
    paymentId: randomUUID(),
    orderId: randomUUID(),
    reason: 'partial_amount',
    expectedAmount: 230_000,
    receivedAmount: 200_000,
    status: 'pending',
    resolution: null,
    note: null,
    resolvedBy: null,
    resolvedAt: null,
    createdAt: '2026-12-24T02:58:00.000Z',
    ...overrides,
  };
}

function makeDetail(overrides: Partial<ReconciliationDetailDto> = {}): ReconciliationDetailDto {
  return {
    ...makeCase(),
    occurredAt: '2026-12-24T02:57:30.000Z',
    providerRefSuffix: 'a1b2c3',
    ...overrides,
  };
}

describe('Admin reconciliations & order payments routes (integration)', () => {
  let app: ReturnType<typeof createApp>;
  let order: Awaited<ReturnType<typeof seedPaidOrder>>;
  let admin: Awaited<ReturnType<typeof signInAs>>;

  beforeEach(async () => {
    vi.resetAllMocks();
    app = createReconciliationApp();
    order = await seedPaidOrder(db);
    admin = await signInAs(db, 'admin');
  });

  it('restricts order payments and reconciliation endpoints strictly to admins', async () => {
    const customer = await signInAs(db, 'customer');
    const staff = await signInAs(db, 'staff', order.cinemaId);
    const manager = await signInAs(db, 'manager', order.cinemaId);
    const caseId = randomUUID();

    await request(app).get(`${ORDERS_BASE}/${order.orderId}/payments`).expect(401);
    await request(app).get(RECONCILIATIONS_BASE).expect(401);
    await request(app).get(`${RECONCILIATIONS_BASE}/${caseId}`).expect(401);
    await request(app)
      .post(`${RECONCILIATIONS_BASE}/${caseId}/close`)
      .send({ status: 'resolved', resolution: 'no_action', note: 'Test' })
      .expect(401);

    for (const user of [customer, staff, manager]) {
      await request(app)
        .get(`${ORDERS_BASE}/${order.orderId}/payments`)
        .set('authorization', user.authorization)
        .expect(403);
      await request(app)
        .get(RECONCILIATIONS_BASE)
        .set('authorization', user.authorization)
        .expect(403);
      await request(app)
        .get(`${RECONCILIATIONS_BASE}/${caseId}`)
        .set('authorization', user.authorization)
        .expect(403);
      await request(app)
        .post(`${RECONCILIATIONS_BASE}/${caseId}/close`)
        .set('authorization', user.authorization)
        .send({ status: 'resolved', resolution: 'no_action', note: 'Test' })
        .expect(403);
    }
  });

  it('lists order payment attempts for admin and returns 404 or 503 appropriately', async () => {
    const attempt: PaymentAttempt = {
      paymentId: randomUUID(),
      orderId: order.orderId,
      amount: 230_000,
      status: 'succeeded',
      provider: 'payos',
      providerRefSuffix: 'a1b2c3',
      transferNote: 'DH7890123',
      createdAt: '2026-12-24T02:52:00.000Z',
      expiresAt: '2026-12-24T02:57:00.000Z',
    };
    listAttempts.mockResolvedValueOnce([attempt]);

    const res = await request(app)
      .get(`${ORDERS_BASE}/${order.orderId}/payments`)
      .set('authorization', admin.authorization)
      .expect(200);

    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.data).toEqual([attempt]);

    const missing = await request(app)
      .get(`${ORDERS_BASE}/${randomUUID()}/payments`)
      .set('authorization', admin.authorization)
      .expect(404);
    expect(missing.body.code).toBe('ORDER.NOT_FOUND');

    listAttempts.mockRejectedValueOnce(new ServiceUnavailableException());
    await request(app)
      .get(`${ORDERS_BASE}/${order.orderId}/payments`)
      .set('authorization', admin.authorization)
      .expect(503);
  });

  it('lists and reads matched and unlinked cases, enriches customer contact and warns on settled payments', async () => {
    const orderRow = await db('orders').where({ id: order.orderId }).first<{
      booking_code: string;
      cinema_name: string;
      contact_name: string;
      contact_email: string;
    }>('booking_code', 'cinema_name', 'contact_name', 'contact_email');
    const settledPaymentId = randomUUID();
    await db('payment_events').insert({
      event_id: randomUUID(),
      payment_id: settledPaymentId,
      order_id: order.orderId,
      fingerprint: 'a'.repeat(64),
      status: 'succeeded',
      amount: 230_000,
      currency: 'VND',
      occurred_at: new Date('2026-12-24T02:55:00.000Z'),
      outcome: 'applied',
      reason: null,
    });

    const matchedCase = makeCase({
      orderId: order.orderId,
      paymentId: settledPaymentId,
    });
    const unlinkedCase = makeCase({
      orderId: null,
      paymentId: null,
      expectedAmount: null,
      receivedAmount: 150_000,
      reason: 'payment_not_found',
    });
    const matchedDetail: ReconciliationDetailDto = {
      ...matchedCase,
      occurredAt: '2026-12-24T02:57:30.000Z',
      providerRefSuffix: 'a1b2c3',
    };
    const unlinkedDetail: ReconciliationDetailDto = {
      ...unlinkedCase,
      occurredAt: '2026-12-24T02:57:30.000Z',
      providerRefSuffix: 'a1b2c3',
    };

    listReconciliations.mockResolvedValueOnce({
      items: [matchedCase, unlinkedCase],
      page: 1,
      limit: 20,
      total: 2,
    });

    const listRes = await request(app)
      .get(RECONCILIATIONS_BASE)
      .set('authorization', admin.authorization)
      .expect(200);

    expect(listRes.body.data).toEqual([
      {
        reconciliationId: matchedCase.id,
        status: 'pending',
        reason: 'partial_amount',
        expectedAmount: 230_000,
        receivedAmount: 200_000,
        orderId: order.orderId,
        bookingCode: orderRow!.booking_code,
        cinemaName: orderRow!.cinema_name,
        createdAt: matchedCase.createdAt,
      },
      {
        reconciliationId: unlinkedCase.id,
        status: 'pending',
        reason: 'payment_not_found',
        expectedAmount: null,
        receivedAmount: 150_000,
        orderId: null,
        bookingCode: null,
        cinemaName: null,
        createdAt: unlinkedCase.createdAt,
      },
    ]);

    getReconciliation.mockResolvedValueOnce(matchedDetail);
    const detailRes = await request(app)
      .get(`${RECONCILIATIONS_BASE}/${matchedDetail.id}`)
      .set('authorization', admin.authorization)
      .expect(200);

    expect(detailRes.body.data).toEqual({
      reconciliationId: matchedDetail.id,
      paymentId: settledPaymentId,
      status: 'pending',
      reason: 'partial_amount',
      expectedAmount: 230_000,
      receivedAmount: 200_000,
      orderId: order.orderId,
      bookingCode: orderRow!.booking_code,
      cinemaName: orderRow!.cinema_name,
      createdAt: matchedDetail.createdAt,
      occurredAt: '2026-12-24T02:57:30.000Z',
      providerRefSuffix: 'a1b2c3',
      customerName: orderRow!.contact_name,
      customerEmail: orderRow!.contact_email,
      settledPaymentOutcome: 'applied',
      resolution: null,
      note: null,
      resolvedBy: null,
      resolvedAt: null,
    });
    expect(JSON.stringify(detailRes.body)).not.toContain('payload');
    expect(JSON.stringify(detailRes.body)).not.toContain('signature');
    expect(JSON.stringify(detailRes.body)).not.toContain('checkoutUrl');

    getReconciliation.mockResolvedValueOnce(unlinkedDetail);
    const unlinkedRes = await request(app)
      .get(`${RECONCILIATIONS_BASE}/${unlinkedDetail.id}`)
      .set('authorization', admin.authorization)
      .expect(200);
    expect(unlinkedRes.body.data).toMatchObject({
      reconciliationId: unlinkedDetail.id,
      orderId: null,
      bookingCode: null,
      cinemaName: null,
      customerName: null,
      customerEmail: null,
      settledPaymentOutcome: null,
    });
  });

  it('closes a case for one of two concurrent admins, does not touch orders/refunds and omits audit when Payment fails', async () => {
    const secondAdmin = await signInAs(db, 'admin');
    const caseId = randomUUID();

    // Reject extra fields (such as spoofed resolvedBy in browser body) with 400 VALIDATION.
    const extraBodyRes = await request(app)
      .post(`${RECONCILIATIONS_BASE}/${caseId}/close`)
      .set('authorization', admin.authorization)
      .send({
        status: 'resolved',
        resolution: 'refunded',
        note: 'Spoofed resolver',
        resolvedBy: secondAdmin.id,
      })
      .expect(400);
    expect(extraBodyRes.body.code).toBe('VALIDATION');

    // Payment failure (503 / 404) writes zero audit entries.
    closeReconciliation.mockRejectedValueOnce(new ServiceUnavailableException());
    await request(app)
      .post(`${RECONCILIATIONS_BASE}/${caseId}/close`)
      .set('authorization', admin.authorization)
      .send({
        status: 'resolved',
        resolution: 'refunded',
        note: 'Payment down',
      })
      .expect(503);

    closeReconciliation.mockRejectedValueOnce(new ReconciliationNotFoundException());
    const notFoundRes = await request(app)
      .post(`${RECONCILIATIONS_BASE}/${caseId}/close`)
      .set('authorization', admin.authorization)
      .send({
        status: 'resolved',
        resolution: 'refunded',
        note: 'Missing case',
      })
      .expect(404);
    expect(notFoundRes.body.code).toBe('RECONCILIATION.NOT_FOUND');

    const auditRepo = new AuditLogsRepository(db);
    expect((await auditRepo.list({ page: 1, limit: 10, targetId: caseId })).total).toBe(0);

    // Concurrent close by two admins: Payment serializes and accepts only the first.
    let closedState: ReconciliationDetailDto | null = null;
    closeReconciliation.mockImplementation(async (id, body) => {
      if (closedState) throw new ReconciliationAlreadyClosedException();
      closedState = makeDetail({
        id,
        orderId: order.orderId,
        paymentId: null,
        status: body.status,
        resolution: body.resolution,
        note: body.note,
        resolvedBy: body.resolvedBy,
        resolvedAt: '2026-12-24T03:05:00.000Z',
      });
      return closedState;
    });

    const orderBefore = await db('orders').where({ id: order.orderId }).first('status', 'version');
    const refundsBefore = await db('refunds').where({ order_id: order.orderId });

    const [resA, resB] = await Promise.all([
      request(app)
        .post(`${RECONCILIATIONS_BASE}/${caseId}/close`)
        .set('authorization', admin.authorization)
        .send({
          status: 'resolved',
          resolution: 'refunded',
          note: 'Customer called, transferred 200,000 VND back, ref FT26358999',
        }),
      request(app)
        .post(`${RECONCILIATIONS_BASE}/${caseId}/close`)
        .set('authorization', secondAdmin.authorization)
        .send({
          status: 'dismissed',
          resolution: 'no_action',
          note: 'Concurrent dismiss attempt',
        }),
    ]);

    expect([resA.status, resB.status].sort()).toEqual([200, 409]);
    const winnerRes = resA.status === 200 ? resA : resB;
    const loserRes = resA.status === 409 ? resA : resB;
    expect(loserRes.body.code).toBe('RECONCILIATION.ALREADY_CLOSED');
    expect([admin.fullName, secondAdmin.fullName]).toContain(winnerRes.body.data.resolvedBy);

    // Order and refunds remain untouched.
    const orderAfter = await db('orders').where({ id: order.orderId }).first('status', 'version');
    const refundsAfter = await db('refunds').where({ order_id: order.orderId });
    expect(orderAfter).toEqual(orderBefore);
    expect(refundsAfter).toEqual(refundsBefore);

    // Audit log recorded exactly once for the winning admin.
    const audits = await auditRepo.list({
      page: 1,
      limit: 10,
      action: 'reconciliation.close',
      targetId: caseId,
    });
    expect(audits.total).toBe(1);
    expect(audits.items[0]).toMatchObject({
      action: 'reconciliation.close',
      targetType: 'reconciliation',
      targetId: caseId,
      cinemaId: order.cinemaId,
      actorId: closedState!.resolvedBy,
    });
  });

  it('adds the missing audit when the same admin retries after a timeout, and only once', async () => {
    const caseId = randomUUID();
    const body = { status: 'resolved', resolution: 'refunded', note: 'Transferred back, ref FT1' };
    const close = () =>
      request(app)
        .post(`${RECONCILIATIONS_BASE}/${caseId}/close`)
        .set('authorization', admin.authorization)
        .send(body);
    const audits = () => new AuditLogsRepository(db).list({ page: 1, limit: 10, targetId: caseId });

    // Payment closed the case, but its answer came too late.
    closeReconciliation.mockRejectedValueOnce(new GatewayTimeoutException());
    await close().expect(504);
    expect((await audits()).total).toBe(0);

    closeReconciliation.mockImplementation(async (id, sent) =>
      makeDetail({
        id,
        orderId: null,
        paymentId: null,
        ...sent,
        resolvedAt: '2026-12-24T03:05:00.000Z',
      }),
    );
    const retries = await Promise.all([close(), close(), close()]);
    expect(retries.map(({ status }) => status)).toEqual([200, 200, 200]);

    const { total, items } = await audits();
    expect(total).toBe(1);
    expect(items[0]).toMatchObject({ action: 'reconciliation.close', actorId: admin.id });
  });
});
