import type { PaymentStatus } from '@repo/backend';
import { paymentQrSchema } from '@repo/contracts';
import type { Db } from '@repo/backend/database';

import { ProviderOrderCodeCollisionException } from '../payments.errors';
import type {
  AttachProviderLinkParams,
  CreateOrFindPaymentResult,
  PaymentProvider,
  NewPayment,
  Payment,
  UpdatePaymentStatusParams,
} from './payments.model';

type PaymentRow = {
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
  'qr',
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

  private paymentRows() {
    return this.db<PaymentRow>('payments');
  }

  async findByReference(provider: PaymentProvider, reference: string) {
    const row = await this.paymentRows()
      .where({ provider, provider_order_code: reference })
      .first<PaymentRow>(PAYMENT_COLUMNS);
    return row ? toPayment(row) : null;
  }

  async settlePending(id: string, provider: PaymentProvider, status: 'failed' | 'succeeded') {
    const [row] = await this.paymentRows()
      .where({ id, provider, status: 'pending' })
      .where('expires_at', '>', this.db.raw('clock_timestamp()'))
      .update({ status, updated_at: this.db.fn.now() })
      .returning<PaymentRow[]>(PAYMENT_COLUMNS);
    return row ? toPayment(row) : null;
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

  async countByOrderId(orderId: string): Promise<number> {
    const result = await this.paymentRows()
      .where({ order_id: orderId })
      .count<{ count: string | number }>({ count: '*' })
      .first();

    return Number(result?.count ?? 0);
  }

  async createOrFindActive(input: NewPayment): Promise<CreateOrFindPaymentResult> {
    try {
      const [inserted] = await this.paymentRows()
        .insert({
          order_id: input.orderId,
          amount: input.amount,
          provider: input.provider,
          provider_order_code: input.providerOrderCode,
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
    const [updated] = await this.paymentRows()
      .where({ id: params.id, status: 'pending' })
      .andWhere((qb) => {
        qb.whereNull('provider_ref').orWhere('provider_ref', params.providerRef);
      })
      .update({
        provider_ref: params.providerRef,
        checkout_url: params.checkoutUrl,
        status: params.status,
        updated_at: params.updatedAt,
        ...(params.qr === undefined ? {} : { qr: JSON.stringify(params.qr) }),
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
      .update({
        status: params.status,
        updated_at: params.updatedAt,
      })
      .returning<PaymentRow[]>(PAYMENT_COLUMNS);

    return updated ? toPayment(updated) : null;
  }
}

function toPayment(row: PaymentRow): Payment {
  return {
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
