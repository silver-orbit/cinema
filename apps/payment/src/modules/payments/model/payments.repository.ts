import type { PaymentProvider, PaymentStatus } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import { ProviderOrderCodeCollisionException } from '../payments.errors';
import type {
  AttachProviderLinkParams,
  CreateOrFindPaymentResult,
  NewPayment,
  Payment,
  UpdatePaymentStatusParams,
} from './payments.model';

type PaymentRow = {
  id: string;
  order_id: string;
  amount: number;
  provider: PaymentProvider;
  provider_order_code: string | number | null;
  provider_ref: string | null;
  checkout_url: string | null;
  status: PaymentStatus;
  expires_at: Date;
  created_at: Date;
  updated_at: Date;
};

const PAYMENT_COLUMNS: (keyof PaymentRow)[] = [
  'id',
  'order_id',
  'amount',
  'provider',
  'provider_order_code',
  'provider_ref',
  'checkout_url',
  'status',
  'expires_at',
  'created_at',
  'updated_at',
];

const ACTIVE_STATUSES: readonly PaymentStatus[] = ['pending', 'succeeded'];
const PG_UNIQUE_VIOLATION = '23505';
const ACTIVE_ORDER_INDEX = 'payments_active_order_id_idx';
const PROVIDER_ORDER_CODE_CONSTRAINT = 'payments_provider_order_code_unique';

export class PaymentsRepository {
  constructor(private readonly db: Db) {}

  with(trx: Knex.Transaction): PaymentsRepository {
    return new PaymentsRepository(trx);
  }

  private payments(db: Db = this.db) {
    return db<PaymentRow>('payments');
  }

  async findById(id: string): Promise<Payment | null> {
    const row = await this.payments().where({ id }).first<PaymentRow>(PAYMENT_COLUMNS);
    return row ? toPayment(row) : null;
  }

  async findActiveByOrderId(orderId: string): Promise<Payment | null> {
    const row = await this.payments()
      .where({ order_id: orderId })
      .whereIn('status', ACTIVE_STATUSES)
      .orderBy([
        { column: 'created_at', order: 'desc' },
        { column: 'id', order: 'desc' },
      ])
      .first<PaymentRow>(PAYMENT_COLUMNS);

    return row ? toPayment(row) : null;
  }

  async countByOrderId(orderId: string): Promise<number> {
    const result = await this.payments()
      .where({ order_id: orderId })
      .count<{ count: string | number }>({ count: '*' })
      .first();

    return Number(result?.count ?? 0);
  }

  async createOrFindActive(input: NewPayment): Promise<CreateOrFindPaymentResult> {
    try {
      const [inserted] = await this.payments()
        .insert({
          order_id: input.orderId,
          amount: input.amount,
          provider: input.provider,
          provider_order_code: String(input.providerOrderCode),
          provider_ref: null,
          checkout_url: null,
          status: 'pending',
          expires_at: input.expiresAt,
          created_at: input.now,
          updated_at: input.now,
        })
        .returning<PaymentRow[]>(PAYMENT_COLUMNS);

      if (!inserted) {
        throw new Error('Failed to insert payment record');
      }

      return { payment: toPayment(inserted), created: true };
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
    const [updated] = await this.payments()
      .where({ id: params.id, status: 'pending' })
      .andWhere((qb) => {
        qb.whereNull('provider_ref').orWhere('provider_ref', params.providerRef);
      })
      .update({
        provider_ref: params.providerRef,
        checkout_url: params.checkoutUrl,
        status: params.status,
        updated_at: params.updatedAt,
      })
      .returning<PaymentRow[]>(PAYMENT_COLUMNS);

    return updated ? toPayment(updated) : null;
  }

  /**
   * Atomically transitions status from `pending` to `params.status`. Returns `null` if the row
   * is no longer `pending` (for example, concurrently marked `succeeded`).
   */
  async updateStatus(params: UpdatePaymentStatusParams): Promise<Payment | null> {
    const [updated] = await this.payments()
      .where({ id: params.id, status: 'pending' })
      .update({
        status: params.status,
        updated_at: params.updatedAt,
      })
      .returning<PaymentRow[]>(PAYMENT_COLUMNS);

    return updated ? toPayment(updated) : null;
  }
}

function toPayment(row: PaymentRow): Payment {
  const providerOrderCode =
    row.provider_order_code === null ? null : Number(row.provider_order_code);
  if (providerOrderCode !== null && !Number.isSafeInteger(providerOrderCode)) {
    throw new RangeError('Persisted provider_order_code exceeds safe integer range');
  }

  return {
    id: row.id,
    orderId: row.order_id,
    amount: row.amount,
    provider: row.provider,
    providerOrderCode,
    providerRef: row.provider_ref,
    checkoutUrl: row.checkout_url,
    status: row.status,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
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
