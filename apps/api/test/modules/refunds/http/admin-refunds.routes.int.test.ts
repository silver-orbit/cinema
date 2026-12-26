import { createApp } from '@/app';
import { composeApi, type createAppModule } from '@/app.module';
import { AccessTokenService } from '@/common/auth';
import { AuditLogsRepository } from '@/modules/audit-logs/model/audit-logs.repository';
import { TmdbClient } from '@/modules/movies';
import { createLogger, GatewayTimeoutException } from '@repo/backend';
import { useTestDb } from '@test/support/database';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { seedPaidOrder } from '@test/support/factories/orders';
import { signInAs } from '@test/support/factories/sessions';
import { testConfig, testEnv } from '@test/support/helpers';
import { openTransaction } from '@test/support/locks';
import { randomUUID } from 'node:crypto';
import { pino } from 'pino';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { db } = useTestDb();
const config = testConfig();
const BASE = '/api/v1/admin/refunds';
const EMAIL = 'guest@example.com';
const NUMBER = '0123456789';
const account = { bankBin: '970436', accountNumber: NUMBER, accountName: 'NGUYEN VAN AN' };
const other = { bankBin: '970422', accountNumber: '9988776655', accountName: 'NGUYEN VAN AN' };
const GRANT = 'guest'.padEnd(43, 'x');
const transferNotes = vi.fn<(orderId: string, requestId?: string) => Promise<string[]>>();

/** A fresh app per test, so its in-memory rate limits start empty. */
function createRefundApp(logger = createLogger(testEnv(), 'api')) {
  const module = composeApi({
    db,
    accessTokens: new AccessTokenService(config.auth.jwt),
    otp: {} as never,
    mailer: {} as never,
    payments: {
      createLink: vi.fn(),
      cancel: vi.fn(),
      listAttempts: vi.fn(),
      transferNotes,
      listReconciliations: vi.fn(),
      getReconciliation: vi.fn(),
      closeReconciliation: vi.fn(),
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
      find: (token) =>
        Promise.resolve(token === GRANT ? { email: EMAIL, bookingCode: null } : undefined),
      end: vi.fn(),
    },
  });
  return createApp(config, logger, module as unknown as ReturnType<typeof createAppModule>);
}

let app: ReturnType<typeof createApp>;
let order: Awaited<ReturnType<typeof seedPaidOrder>>;
let staff: Awaited<ReturnType<typeof signInAs>>;

const call = (
  method: 'get' | 'post' | 'put',
  path: string,
  body?: object,
  auth = staff.authorization,
) => {
  const req = request(app)[method](`${BASE}${path}`).set('authorization', auth);
  return body ? req.send(body) : req;
};
const sentTo = ({ bankBin, accountNumber } = account) => ({
  bankBin,
  accountNumberLast4: accountNumber.slice(-4),
});
const complete = (id: string, auth?: string, to = account) =>
  call(
    'post',
    `/${id}/complete`,
    { transactionRef: 'FT26358123456', note: 'Bank app', sentTo: sentTo(to) },
    auth,
  );
const fail = (id: string, reason = 'Account not found', auth?: string) =>
  call('post', `/${id}/fail`, { reason }, auth);
const enterAccount = (id: string, body: object = {}, auth?: string) =>
  call('put', `/${id}/account`, { transferNote: 'DH1234567', ...other, ...body }, auth);

async function lateRefund(row: object = {}) {
  const eventId = randomUUID();
  await db('payment_events').insert({
    event_id: eventId,
    payment_id: randomUUID(),
    order_id: order.orderId,
    fingerprint: 'a'.repeat(64),
    status: 'succeeded',
    amount: 210_000,
    currency: 'VND',
    occurred_at: db.fn.now(),
    outcome: 'refund_pending',
    reason: 'additional_payment',
  });
  const [refund] = await db('refunds')
    .insert({
      order_id: order.orderId,
      cinema_id: order.cinemaId,
      source: 'late_payment',
      payment_event_id: eventId,
      status: 'awaiting_account',
      amount: 210_000,
      percent: 100,
      ...row,
    })
    .returning<{ id: string }[]>('id');
  return refund!.id;
}
const bank = {
  bank_bin: account.bankBin,
  account_number: account.accountNumber,
  account_name: account.accountName,
};
const requested = () => lateRefund({ status: 'requested', ...bank });
const saved = (id: string) => db('refunds').where({ id }).first<Record<string, unknown>>();
const mails = () =>
  db('ticket_email_requests')
    .orderBy('created_at')
    .select<{ kind: string; data: Record<string, unknown> }[]>('kind', 'data');
const audits = () => db('audit_logs').orderBy('created_at').select<Record<string, unknown>[]>();

beforeEach(async () => {
  app = createRefundApp();
  order = await seedPaidOrder(db);
  staff = await signInAs(db, 'staff', order.cinemaId);
  transferNotes.mockReset().mockResolvedValue(['DH1234567', 'DH7654321']);
});
afterEach(() => {
  vi.restoreAllMocks();
});

it('runs from a cancelled booking, through a wrong account, to a completed refund', async () => {
  const asGuest = (method: 'post' | 'put', path: string, body: object) =>
    request(app)
      [method](`/api/v1/orders/${order.orderId}/refunds${path}`)
      .set({ origin: config.app.corsOrigins[0]!, cookie: `booking_lookup=${GRANT}` })
      .send(body);
  const opened = await asGuest('post', '', { version: 3, account }).expect(201);
  const { refundId, amount } = opened.body.data;
  expect(amount).toBe(168_000);

  expect((await call('get', '').expect(200)).body.data).toMatchObject([{ refundId, amount }]);
  const failed = await fail(refundId, 'Name does not match').expect(200);
  expect(failed.body.data).toMatchObject({
    status: 'awaiting_account',
    accountIssue: 'Name does not match',
    order: { status: 'cancelled' },
  });
  await complete(refundId).expect(409);

  await asGuest('put', `/${refundId}/account`, other).expect(200);
  const done = await complete(refundId, undefined, other).expect(200);
  expect(done.body.data).toMatchObject({
    status: 'succeeded',
    amount: 168_000,
    percent: 80,
    account: other,
    accountIssue: null,
    processedBy: staff.fullName,
  });
  expect((await mails()).map(({ kind }) => kind)).toEqual([
    'refund-requested',
    'refund-account-needed',
    'refund-completed',
  ]);
  expect((await call('get', '').expect(200)).body.data).toEqual([]);
});

describe('GET /admin/refunds', () => {
  it('lists requested refunds oldest first with a masked account', async () => {
    const newer = await requested();
    const older = await requested();
    await db('refunds')
      .where({ id: older })
      .update({ created_at: db.raw("now() - interval '1 day'") });
    await lateRefund();

    const res = await call('get', '').expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.meta.total).toBe(2);
    expect(res.body.data.map((row: { refundId: string }) => row.refundId)).toEqual([older, newer]);
    expect(res.body.data[0]).toEqual({
      refundId: older,
      orderId: order.orderId,
      bookingCode: order.order.bookingCode,
      cinemaName: 'Cinema',
      source: 'late_payment',
      status: 'requested',
      amount: 210_000,
      bankBin: '970436',
      accountNumberMasked: '******6789',
      createdAt: expect.any(String),
    });
    expect(res.text).not.toContain(NUMBER);
  });

  it('filters by status, source and booking code, and paginates', async () => {
    const waiting = await lateRefund();
    const ready = await requested();
    const ids = async (query: string) =>
      (await call('get', `?${query}`).expect(200)).body.data.map(
        (row: { refundId: string }) => row.refundId,
      );
    expect(await ids('status=awaiting_account')).toEqual([waiting]);
    expect(await ids('status=awaiting_account&status=requested')).toEqual([waiting, ready]);
    expect(await ids('status=awaiting_account&status=requested&limit=1&page=2')).toEqual([ready]);
    expect(await ids('source=cancellation')).toEqual([]);
    expect(await ids(`q=${order.order.bookingCode.toLowerCase()}`)).toEqual([ready]);
    expect(await ids('q=ZZZZZZZZZZ')).toEqual([]);
    await call('get', '?status=unknown').expect(400);
  });
});

describe('GET /admin/refunds/:id', () => {
  it('shows the full account and the order', async () => {
    const id = await requested();
    const res = await call('get', `/${id}`).expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.data).toEqual({
      refundId: id,
      source: 'late_payment',
      status: 'requested',
      method: 'manual',
      amount: 210_000,
      percent: 100,
      account,
      accountIssue: null,
      transactionRef: null,
      note: null,
      processedBy: null,
      createdAt: expect.any(String),
      completedAt: null,
      order: {
        orderId: order.orderId,
        bookingCode: order.order.bookingCode,
        status: 'paid',
        totalAmount: 210_000,
        movieTitle: 'Movie',
        cinemaName: 'Cinema',
        startAt: order.order.startAt.toISOString(),
      },
    });
  });
});

describe('POST /admin/refunds/:id/complete', () => {
  it('saves the transfer, queues the mail and audits it without the account number', async () => {
    const id = await requested();
    const res = await complete(id).expect(200);
    expect(res.body.data).toMatchObject({
      status: 'succeeded',
      transactionRef: 'FT26358123456',
      note: 'Bank app',
      processedBy: staff.fullName,
      completedAt: expect.any(String),
    });
    expect(await saved(id)).toMatchObject({ processed_by: staff.id, amount: 210_000 });
    expect(await mails()).toMatchObject([
      {
        kind: 'refund-completed',
        data: { transactionRef: 'FT26358123456', accountNumberMasked: '******6789' },
      },
    ]);
    const logs = await audits();
    expect(logs).toMatchObject([
      {
        action: 'refund.complete',
        actor_id: staff.id,
        target_id: id,
        cinema_id: order.cinemaId,
        changes: {
          status: ['requested', 'succeeded'],
          transactionRef: [null, 'FT26358123456'],
        },
      },
    ]);
    expect(JSON.stringify([logs, await mails()])).not.toContain(NUMBER);
  });

  it('lets only one of two staff members record it', async () => {
    const id = await requested();
    const manager = await signInAs(db, 'manager', order.cinemaId);
    // Hold the refund so both requests are in flight together.
    const holding = await openTransaction(db);
    await holding('refunds').where({ id }).forUpdate().first('id');
    const sent = [complete(id), complete(id, manager.authorization)].map((req) =>
      req.then((res) => res),
    );
    await vi.waitFor(async () => {
      const { rows } = await db.raw<{ rows: { n: string }[] }>(
        `SELECT count(*) AS n FROM pg_stat_activity WHERE wait_event_type = 'Lock'
           AND datname = current_database() AND query ILIKE '%refunds%' AND pid <> pg_backend_pid()`,
      );
      expect(Number(rows[0]!.n)).toBeGreaterThanOrEqual(2);
    });
    await holding.rollback();
    const results = await Promise.all(sent);
    expect(results.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(results.find((res) => res.status === 409)!.body.code).toBe('REFUND.INVALID_STATUS');
    expect(await mails()).toHaveLength(1);
    expect(await audits()).toHaveLength(1);
  });

  it.each([
    ['another number at the same bank', { ...account, accountNumber: other.accountNumber }],
    ['the same number at another bank', { ...account, bankBin: other.bankBin }],
  ])('refuses a transfer to the old account after the customer entered %s', async (_, next) => {
    const id = await requested();
    await fail(id).expect(200);
    await enterAccount(id, next).expect(200);
    const before = { mails: await mails(), audits: await audits() };

    const late = await complete(id).expect(409);
    expect(late.body.code).toBe('REFUND.ACCOUNT_CHANGED');
    expect(late.text).not.toContain(next.accountNumber);
    expect(await saved(id)).toMatchObject({ status: 'requested', transaction_ref: null });
    expect({ mails: await mails(), audits: await audits() }).toEqual(before);

    await complete(id, undefined, next).expect(200);
  });

  it('rejects an amount, a bad reference and a missing or full account number', async () => {
    const id = await requested();
    const valid = { transactionRef: 'x'.repeat(100), sentTo: sentTo() };
    for (const change of [
      { amount: 1 },
      { transactionRef: '   ' },
      { transactionRef: 'x'.repeat(101) },
      { transactionRef: undefined },
      { sentTo: undefined },
      { sentTo: { ...sentTo(), accountNumberLast4: NUMBER } },
    ])
      await call('post', `/${id}/complete`, { ...valid, ...change }).expect(400);
    expect(await saved(id)).toMatchObject({ status: 'requested' });
    await call('post', `/${id}/complete`, valid).expect(200);
  });

  it('changes nothing when the audit log cannot be written', async () => {
    const id = await requested();
    vi.spyOn(AuditLogsRepository.prototype, 'create').mockRejectedValue(new Error('down'));
    await complete(id).expect(500);
    expect(await saved(id)).toMatchObject({ status: 'requested', transaction_ref: null });
    expect(await mails()).toEqual([]);
  });
});

describe('POST /admin/refunds/:id/fail', () => {
  it('hides the account number that staff typed in the reason', async () => {
    const id = await requested();
    const res = await fail(id, `${NUMBER} does not exist`).expect(200);
    expect(res.body.data).toMatchObject({
      status: 'awaiting_account',
      accountIssue: '******6789 does not exist',
      processedBy: null,
    });
    const queued = await mails();
    expect(queued).toMatchObject([
      { kind: 'refund-account-needed', data: { reason: '******6789 does not exist' } },
    ]);
    const logs = await audits();
    expect(logs).toMatchObject([{ action: 'refund.fail', reason: '******6789 does not exist' }]);
    expect(JSON.stringify([queued, logs])).not.toContain(NUMBER);
    expect((await fail(id).expect(409)).body.code).toBe('REFUND.INVALID_STATUS');
  });

  it.each(['0123 456 789', '0123-456-789', '01 23.45 67\u00a089'])(
    'hides the account number typed as %s',
    async (typed) => {
      const id = await requested();
      const res = await fail(id, `Account ${typed} is closed since 2025`).expect(200);
      expect(res.body.data.accountIssue).toBe('Account ******6789 is closed since 2025');
    },
  );

  it('rejects an empty or too long reason', async () => {
    const id = await requested();
    await fail(id, ' ').expect(400);
    await fail(id, 'x'.repeat(301)).expect(400);
  });
});

describe('PUT /admin/refunds/:id/account', () => {
  it('saves the account of a customer who knows a transfer note of the order', async () => {
    const id = await lateRefund({ account_issue: 'Closed', ...bank });
    const res = await enterAccount(id, { transferNote: 'CT dh7654321 GD 99' }).expect(200);
    expect(res.body.data).toMatchObject({ status: 'requested', account: other, amount: 210_000 });
    expect(transferNotes).toHaveBeenCalledWith(order.orderId, expect.any(String));
    const queued = await mails();
    expect(queued).toMatchObject([
      { kind: 'refund-requested', data: { accountNumberMasked: '******6655' } },
    ]);
    const logs = await audits();
    expect(logs).toMatchObject([
      {
        action: 'refund.account_change',
        actor_id: staff.id,
        changes: { accountNumberMasked: ['******6789', '******6655'] },
      },
    ]);
    expect(JSON.stringify([queued, logs])).not.toMatch(/0123456789|9988776655/);
  });

  it('refuses a wrong note without showing the right one', async () => {
    const id = await lateRefund();
    const res = await enterAccount(id, { transferNote: 'DH0000000' }).expect(422);
    expect(res.body.code).toBe('REFUND.TRANSFER_NOTE_MISMATCH');
    expect(res.text).not.toMatch(/DH1234567|DH7654321/);
    expect(await saved(id)).toMatchObject({ status: 'awaiting_account', account_number: null });
    expect(await audits()).toEqual([]);
  });

  it('refuses a refund that already has an account, before asking Payment', async () => {
    const id = await requested();
    expect((await enterAccount(id).expect(409)).body.code).toBe('REFUND.INVALID_STATUS');
    expect(transferNotes).not.toHaveBeenCalled();
  });

  it('checks the status again when the customer was faster', async () => {
    const id = await lateRefund();
    transferNotes.mockImplementation(async () => {
      // No lock is held during the call to Payment.
      await db('refunds')
        .where({ id })
        .update({ status: 'requested', ...bank });
      return ['DH1234567'];
    });
    await enterAccount(id).expect(409);
    expect(await saved(id)).toMatchObject({ account_number: NUMBER });
  });

  it('passes on a Payment timeout and changes nothing', async () => {
    const id = await lateRefund();
    transferNotes.mockRejectedValue(new GatewayTimeoutException());
    await enterAccount(id).expect(504);
    expect(await saved(id)).toMatchObject({ status: 'awaiting_account' });
  });

  it('allows 10 tries for each staff account and refund', async () => {
    const id = await lateRefund();
    for (let i = 0; i < 10; i++) await enterAccount(id, { transferNote: 'DH0000000' }).expect(422);
    await enterAccount(id).expect(429);
    await enterAccount(await lateRefund()).expect(200);
  });
});

describe('access', () => {
  const all = (id: string, auth?: string) => [
    call('get', `/${id}`, undefined, auth),
    complete(id, auth),
    fail(id, undefined, auth),
    enterAccount(id, {}, auth),
  ];

  it('answers a refund of another cinema like an unknown one', async () => {
    const id = await requested();
    const elsewhere = makeCinemaRow();
    await db('cinemas').insert(elsewhere);
    const stranger = await signInAs(db, 'manager', elsewhere.id);
    for (const req of [...all(id, stranger.authorization), ...all(randomUUID())])
      expect((await req.expect(404)).body.code).toBe('REFUND.NOT_FOUND');
    const listed = (query: string, auth: string) =>
      call('get', query, undefined, auth).then((res) => res.body.data.length as number);
    expect(await listed('', stranger.authorization)).toBe(0);
    expect(await listed(`?cinemaId=${order.cinemaId}`, stranger.authorization)).toBe(0);
    expect(transferNotes).not.toHaveBeenCalled();

    const admin = await signInAs(db, 'admin');
    expect(await listed('', admin.authorization)).toBe(1);
    expect(await listed(`?cinemaId=${elsewhere.id}`, admin.authorization)).toBe(0);
    await complete(id, admin.authorization).expect(200);
  });

  it('refuses customers and anonymous callers', async () => {
    const id = await requested();
    const customer = await signInAs(db, 'customer');
    for (const req of all(id, customer.authorization)) await req.expect(403);
    await call('get', '', undefined, customer.authorization).expect(403);
    await request(app).get(BASE).expect(401);
    await request(app).post(`${BASE}/${id}/complete`).send({ transactionRef: 'FT1' }).expect(401);
  });
});

it('never logs an account number or a transfer note', async () => {
  const lines: string[] = [];
  app = createRefundApp(
    pino({ level: 'trace' }, { write: (line: string) => void lines.push(line) }),
  );
  const id = await lateRefund();
  await enterAccount(id, { transferNote: 'DH0000000' }).expect(422);
  await enterAccount(id).expect(200);
  await call('get', `/${id}`).expect(200);
  await complete(id, undefined, other).expect(200);
  await vi.waitFor(() => expect(lines.length).toBeGreaterThanOrEqual(4));
  expect(lines.join('')).not.toMatch(/9988776655|DH\d{7}/);
});
