import {
  ServiceUnavailableException,
  type PaymentCancelOutcome,
  type PaymentStatus,
} from '@repo/backend';
import { paymentQrSchema } from '@repo/contracts';
import type { Db } from '@repo/backend/database';

import {
  PaymentOrderExpiredException,
  ProviderOrderCodeCollisionException,
} from '../payments.errors';
import type {
  ApplyEventTransitionParams,
  AttachProviderLinkParams,
  CreateOrFindPaymentResult,
  FindPaymentForEventParams,
  PaymentProvider,
  NewPayment,
  Payment,
  UpdatePaymentStatusParams,
} from './payments.model';

type PaymentRow = {
  xmin: string;
  id: string;
  order_id: string;
  amount: number;
  provider: PaymentProvider;
  provider_order_code: string | null;
  provider_ref: string | null;
  checkout_url: string | null;
  qr: unknown;
  status: PaymentStatus;
  expires_at: Date;
  provider_expires_at: Date | null;
  next_lookup_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

const PAYMENT_COLUMNS: (keyof PaymentRow)[] = [
  'xmin',
  'id',
  'order_id',
  'amount',
  'provider',
  'provider_order_code',
  'provider_ref',
  'checkout_url',
  'qr',
  'status',
  'expires_at',
  'provider_expires_at',
  'created_at',
  'updated_at',
];

const ACTIVE_STATUSES: readonly PaymentStatus[] = ['pending', 'succeeded'];
const PG_UNIQUE_VIOLATION = '23505';
const ACTIVE_ORDER_INDEX = 'payments_active_order_id_idx';
const PROVIDER_ORDER_CODE_CONSTRAINT = 'payments_provider_order_code_unique';

export class PaymentsRepository {
  constructor(private readonly db: Db) {}

  with(db: Db): PaymentsRepository {
    return new PaymentsRepository(db);
  }

  private paymentRows() {
    return this.db<PaymentRow>('payments');
  }

  async findByReference(provider: PaymentProvider, reference: string) {
    const row = await this.paymentRows()
      .where({ provider, provider_order_code: reference })
      .first<PaymentRow>(PAYMENT_COLUMNS);
    return row ? toPayment(row) : null;
  }

  async findForUpdateByEventRef(params: FindPaymentForEventParams): Promise<Payment | null> {
    if (params.reference !== null) {
      const byReference = await this.paymentRows()
        .where({ provider: params.provider, provider_order_code: params.reference })
        .forUpdate()
        .first<PaymentRow>(PAYMENT_COLUMNS);
      if (byReference) {
        return toPayment(byReference);
      }
    }

    if (params.providerRef !== null) {
      const byProviderRef = await this.paymentRows()
        .where({ provider: params.provider, provider_ref: params.providerRef })
        .forUpdate()
        .first<PaymentRow>(PAYMENT_COLUMNS);
      if (byProviderRef) {
        return toPayment(byProviderRef);
      }
    }

    return null;
  }

  async applyEventTransition(params: ApplyEventTransitionParams): Promise<Payment | null> {
    if (params.providerRef !== null) {
      const conflicting = await this.paymentRows()
        .where({ provider_ref: params.providerRef })
        .whereNot({ id: params.id })
        .first<{ id: string }>('id');
      if (conflicting) {
        return null;
      }
    }

    const query = this.paymentRows().where({ id: params.id, status: 'pending' });
    if (params.providerRef !== null) {
      query.andWhere((qb) => {
        qb.whereNull('provider_ref').orWhere('provider_ref', params.providerRef);
      });
    }

    const changes: Record<string, unknown> = {
      status: params.status,
      qr: null,
      updated_at: params.updatedAt,
    };
    if (params.providerRef !== null) {
      changes.provider_ref = params.providerRef;
    }
    if (params.status === 'failed' || params.status === 'expired') {
      changes.checkout_url = null;
    }

    const [updated] = await query.update(changes).returning<PaymentRow[]>(PAYMENT_COLUMNS);
    return updated ? toPayment(updated) : null;
  }

  async hasUnresolvedReceipt(orderId: string) {
    return Boolean(
      await this.db('provider_events as pe')
        .leftJoin('payments as p', 'p.id', 'pe.payment_id')
        .where('pe.order_id', orderId)
        .where((match) =>
          match
            .where((unresolved) =>
              unresolved
                .whereIn('pe.reconciliation_status', [
                  'partial_payment',
                  'missing_data',
                  'needs_reconciliation',
                ])
                .where((money) =>
                  money
                    .where('pe.amount', '>', 0)
                    .orWhereIn('pe.event_state', ['paid', 'in_progress']),
                ),
            )
            .orWhere((late) =>
              late
                .where('pe.reconciliation_status', 'verified')
                .where('pe.event_state', 'paid')
                .where((closed) =>
                  closed
                    .whereIn('pe.reconciliation_reason', [
                      'paid_after_expiry',
                      'late_payment_after_terminal',
                    ])
                    .orWhereIn('p.status', ['expired', 'failed']),
                ),
            ),
        )
        .first('pe.id'),
    );
  }

  async mockForUpdate(id: string) {
    const row = await this.paymentRows()
      .where({ id, provider: 'mock' })
      .forUpdate()
      .first<PaymentRow>(PAYMENT_COLUMNS);
    return row ? toPayment(row) : null;
  }

  async now() {
    const { rows } = await this.db.raw<{ rows: { now: Date }[] }>(
      'SELECT clock_timestamp() AS now',
    );
    return rows[0]!.now;
  }

  async claimLookup() {
    return this.db.transaction(async (trx) => {
      const row = await trx('payments')
        .where({ provider: 'payos' })
        .whereRaw('next_lookup_at <= now()')
        .orderBy('next_lookup_at')
        .forUpdate()
        .skipLocked()
        .first<PaymentRow & { lookup_attempts: number }>([...PAYMENT_COLUMNS, 'lookup_attempts']);
      if (!row) return;
      const attempt = row.lookup_attempts + 1;
      await trx('payments')
        .where({ id: row.id })
        .update({
          lookup_attempts: attempt,
          next_lookup_at: trx.raw("now()+interval '45 seconds'"),
        });
      return { payment: toPayment(row), attempt };
    });
  }

  async scheduleLookup(id: string, attempt: number, delay: number | null) {
    await this.db('payments')
      .where({ id, lookup_attempts: attempt })
      .update({
        next_lookup_at:
          delay === null ? null : this.db.raw('now()+make_interval(secs => ?)', [delay]),
      });
  }

  async settlePending(id: string, provider: PaymentProvider, status: 'failed' | 'succeeded') {
    return this.db.transaction(async (trx) => {
      const match = { id, provider, status: 'pending' };
      const locked = await trx('payments').where(match).forUpdate().first<{ id: string }>('id');
      if (!locked) return null;
      const [row] = await trx('payments')
        .where(match)
        .whereRaw('coalesce(provider_expires_at, expires_at) > clock_timestamp()')
        .update({ status, qr: null, updated_at: trx.raw('clock_timestamp()') })
        .returning<PaymentRow[]>(PAYMENT_COLUMNS);
      return row ? toPayment(row) : null;
    });
  }

  async findById(id: string): Promise<Payment | null> {
    const row = await this.paymentRows().where({ id }).first<PaymentRow>(PAYMENT_COLUMNS);
    return row ? toPayment(row) : null;
  }

  async findActiveByOrderId(orderId: string): Promise<Payment | null> {
    const row = await this.paymentRows()
      .where({ order_id: orderId })
      .whereIn('status', ACTIVE_STATUSES)
      .orderBy([
        { column: 'created_at', order: 'desc' },
        { column: 'id', order: 'desc' },
      ])
      .first<PaymentRow>(PAYMENT_COLUMNS);

    return row ? toPayment(row) : null;
  }

  async attempts(orderId: string): Promise<Payment[]> {
    const rows = await this.paymentRows()
      .where({ order_id: orderId })
      .select<PaymentRow[]>(PAYMENT_COLUMNS)
      .orderBy([
        { column: 'created_at', order: 'desc' },
        { column: 'id', order: 'desc' },
      ]);
    return rows.map(toPayment);
  }

  async countByOrderId(orderId: string): Promise<number> {
    const result = await this.paymentRows()
      .where({ order_id: orderId })
      .count<{ count: string | number }>({ count: '*' })
      .first();

    return Number(result?.count ?? 0);
  }

  async createOrFindActive(input: NewPayment): Promise<CreateOrFindPaymentResult> {
    try {
      return await this.db.transaction(async (trx) => {
        // A competing attempt may already have finished and left the active index.
        await trx.raw(
          "SELECT pg_advisory_xact_lock(hashtext(current_schema() || ':payment'), hashtext(?))",
          [input.orderId.toLowerCase()],
        );
        const repo = new PaymentsRepository(trx);
        if (await repo.hasUnresolvedReceipt(input.orderId))
          throw new ServiceUnavailableException({ message: 'Payment requires review' });
        const active = await repo.findActiveByOrderId(input.orderId);
        if (active) return { payment: active, created: false };
        if ((await repo.countByOrderId(input.orderId)) !== input.expectedAttempts)
          throw new ServiceUnavailableException({
            message: 'Payment history changed during reconciliation',
          });
        const { rows } = await trx.raw<{ rows: { now: Date }[] }>(
          'SELECT clock_timestamp() AS now',
        );
        const now = rows[0]!.now;
        if (now >= input.expiresAt) throw new PaymentOrderExpiredException();
        const [inserted] = await repo
          .paymentRows()
          .insert({
            order_id: input.orderId,
            amount: input.amount,
            provider: input.provider,
            provider_order_code: input.providerOrderCode,
            provider_ref: null,
            checkout_url: null,
            status: 'pending',
            expires_at: input.expiresAt,
            provider_expires_at: input.providerExpiresAt,
            next_lookup_at:
              input.provider === 'payos' ? trx.raw("now()+interval '15 seconds'") : null,
            created_at: now,
            updated_at: now,
          })
          .returning<PaymentRow[]>(PAYMENT_COLUMNS);

        if (!inserted) {
          throw new Error('Failed to insert payment record');
        }

        return { payment: toPayment(inserted), created: true };
      });
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        if (error.constraint === PROVIDER_ORDER_CODE_CONSTRAINT) {
          throw new ProviderOrderCodeCollisionException();
        }
        if (!error.constraint || error.constraint === ACTIVE_ORDER_INDEX) {
          const existing = await this.findActiveByOrderId(input.orderId);
          if (existing) {
            return { payment: existing, created: false };
          }
        }
      }
      throw error;
    }
  }

  /**
   * Atomically attaches provider link metadata and updates status only while the row is still
   * `pending` (and `provider_ref` is unset or matches). Returns `null` if another request
   * concurrently finalized or updated the row.
   */
  async attachProviderLink(params: AttachProviderLinkParams): Promise<Payment | null> {
    const [updated] = await this.paymentRows()
      .where({ id: params.id, status: 'pending' })
      .whereRaw('xmin = ?::xid', [params.revision])
      .andWhere((qb) => {
        qb.whereNull('provider_ref').orWhere('provider_ref', params.providerRef);
      })
      .update({
        provider_ref: params.providerRef,
        checkout_url: params.checkoutUrl,
        status: params.status,
        updated_at: params.updatedAt,
        // A cleared URL retires the QR; an absent qr on a live link keeps the stored one.
        ...(params.checkoutUrl === null
          ? { qr: null }
          : params.qr === undefined
            ? {}
            : { qr: params.qr === null ? null : JSON.stringify(params.qr) }),
      })
      .returning<PaymentRow[]>(PAYMENT_COLUMNS);

    return updated ? toPayment(updated) : null;
  }

  /**
   * Atomically transitions status from `pending` to `params.status`. Returns `null` if the row
   * is no longer `pending` (for example, concurrently marked `succeeded`).
   */
  async updateStatus(params: UpdatePaymentStatusParams): Promise<Payment | null> {
    const [updated] = await this.paymentRows()
      .where({ id: params.id, status: 'pending' })
      .whereRaw('xmin = ?::xid', [params.revision])
      .update({
        checkout_url: null,
        qr: null,
        status: params.status,
        updated_at: params.updatedAt,
      })
      .returning<PaymentRow[]>(PAYMENT_COLUMNS);

    return updated ? toPayment(updated) : null;
  }

  /** Expires the attempt whose link was just closed, unless money or a newer link arrived. */
  async cancelActiveForOrder(
    orderId: string,
    paymentId: string,
    updatedAt: Date,
  ): Promise<PaymentCancelOutcome> {
    return this.db.transaction(async (trx) => {
      await trx.raw(
        "SELECT pg_advisory_xact_lock(hashtext(current_schema() || ':payment'), hashtext(?))",
        [orderId.toLowerCase()],
      );
      const repo = new PaymentsRepository(trx);
      const active = await repo
        .paymentRows()
        .where({ order_id: orderId })
        .whereIn('status', ACTIVE_STATUSES)
        .forUpdate()
        .first<Pick<PaymentRow, 'id' | 'status'>>('id', 'status');
      // Receipts are written under the row lock, so read them only after taking it.
      if (await repo.hasUnresolvedReceipt(orderId)) return 'unknown';
      if (!active) return 'cancelled';
      if (active.status === 'succeeded') return 'paid';
      if (active.id !== paymentId) return 'unknown';

      await repo.paymentRows().where({ id: active.id }).update({
        status: 'expired',
        checkout_url: null,
        qr: null,
        next_lookup_at: null,
        updated_at: updatedAt,
      });
      return 'cancelled';
    });
  }
}

function toPayment(row: PaymentRow): Payment {
  return {
    revision: row.xmin,
    id: row.id,
    orderId: row.order_id,
    amount: row.amount,
    provider: row.provider,
    providerOrderCode: row.provider_order_code,
    providerRef: row.provider_ref,
    checkoutUrl: row.checkout_url,
    qr: parseQr(row.qr),
    status: row.status,
    expiresAt: row.expires_at,
    providerExpiresAt:
      row.provider_expires_at ??
      (row.provider === 'payos'
        ? new Date(Math.floor(row.expires_at.getTime() / 1000) * 1000)
        : row.expires_at),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function parseQr(raw: unknown): Payment['qr'] {
  const candidate: unknown = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const parsed = paymentQrSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

function isPgUniqueViolation(
  error: unknown,
): error is Error & { code: string; constraint?: string } {
  return (
    error instanceof Error &&
    'code' in error &&
    (error as { code?: unknown }).code === PG_UNIQUE_VIOLATION
  );
}
