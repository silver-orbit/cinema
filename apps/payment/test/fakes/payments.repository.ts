import { ServiceUnavailableException } from '@repo/backend';
import { randomUUID } from 'node:crypto';
import type { PaymentsRepository } from '@/model/payments.repository';
import type { Payment } from '@/model/payments.model';
import { ProviderOrderCodeCollisionException } from '@/payments.errors';

export type FakePaymentsRepository = PaymentsRepository & {
  readonly payments: Payment[];
  restorePayments(snapshot: readonly Payment[]): void;
};

export function createFakePaymentsRepository(
  initialPayments: readonly Omit<Payment, 'revision'>[] = [],
): FakePaymentsRepository {
  const payments: Payment[] = initialPayments.map((p) => clonePayment({ revision: '1', ...p }));

  const fake = {
    payments,

    restorePayments(snapshot: readonly Payment[]) {
      payments.splice(0, payments.length, ...snapshot.map(clonePayment));
    },

    with(): PaymentsRepository {
      return fake as unknown as PaymentsRepository;
    },

    async findByReference(provider, reference) {
      const row = payments.find(
        (item) => item.provider === provider && item.providerOrderCode === reference,
      );
      return row ? clonePayment(row) : null;
    },

    async findForUpdateByEventRef(params) {
      if (params.reference !== null) {
        const byReference = payments.find(
          (item) =>
            item.provider === params.provider && item.providerOrderCode === params.reference,
        );
        if (byReference) return clonePayment(byReference);
      }

      if (params.providerRef !== null) {
        const byProviderRef = payments.find(
          (item) => item.provider === params.provider && item.providerRef === params.providerRef,
        );
        if (byProviderRef) return clonePayment(byProviderRef);
      }

      return null;
    },

    async applyEventTransition(params) {
      if (
        params.providerRef !== null &&
        payments.some((item) => item.id !== params.id && item.providerRef === params.providerRef)
      ) {
        return null;
      }

      const target = payments.find(
        (item) =>
          item.id === params.id &&
          item.status === 'pending' &&
          (params.providerRef === null ||
            item.providerRef === null ||
            item.providerRef === params.providerRef),
      );
      if (!target) {
        return null;
      }

      if (params.providerRef !== null) {
        target.providerRef = params.providerRef;
      }
      if (params.status === 'failed' || params.status === 'expired') {
        target.checkoutUrl = null;
      }
      target.revision = String(Number(target.revision) + 1);
      target.status = params.status;
      target.qr = null;
      target.updatedAt = new Date(params.updatedAt);
      return clonePayment(target);
    },
    async now() {
      return new Date();
    },
    async hasUnresolvedReceipt() {
      return false;
    },
    async mockForUpdate(id) {
      return payments.find((row) => row.id === id && row.provider === 'mock') ?? null;
    },
    async claimLookup() {
      return undefined;
    },
    async scheduleLookup() {},
    async settlePending(id, provider, status) {
      const row = payments.find(
        (row) =>
          row.id === id &&
          row.provider === provider &&
          row.status === 'pending' &&
          row.providerExpiresAt > new Date(),
      );
      if (!row) return null;
      row.revision = String(Number(row.revision) + 1);
      row.status = status;
      row.qr = null;
      return clonePayment(row);
    },
    async findById(id) {
      const target = payments.find((item) => item.id === id);
      return target ? clonePayment(target) : null;
    },

    async findActiveByOrderId(orderId) {
      const active = payments
        .filter(
          (item) =>
            item.orderId === orderId && (item.status === 'pending' || item.status === 'succeeded'),
        )
        .sort(
          (a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id),
        )[0];

      return active ? clonePayment(active) : null;
    },

    async attempts(orderId) {
      return payments
        .filter((p) => p.orderId === orderId)
        .reverse()
        .map(clonePayment);
    },

    async countByOrderId(orderId) {
      return payments.filter((item) => item.orderId === orderId).length;
    },

    async createOrFindActive(input) {
      const existing = payments.find(
        (item) =>
          item.orderId === input.orderId &&
          (item.status === 'pending' || item.status === 'succeeded'),
      );
      if (existing) {
        return { payment: clonePayment(existing), created: false };
      }

      if (payments.filter((row) => row.orderId === input.orderId).length !== input.expectedAttempts)
        throw new ServiceUnavailableException({
          message: 'Payment history changed during reconciliation',
        });
      if (
        payments.some(
          (item) =>
            item.provider === input.provider && item.providerOrderCode === input.providerOrderCode,
        )
      ) {
        throw new ProviderOrderCodeCollisionException();
      }

      const created: Payment = {
        revision: '1',
        id: randomUUID(),
        orderId: input.orderId,
        amount: input.amount,
        provider: input.provider,
        providerOrderCode: input.providerOrderCode,
        providerRef: null,
        checkoutUrl: null,
        qr: null,
        status: 'pending',
        expiresAt: new Date(input.expiresAt),
        providerExpiresAt: new Date(input.providerExpiresAt),
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      payments.push(created);
      return { payment: clonePayment(created), created: true };
    },

    async attachProviderLink(params) {
      const target = payments.find(
        (item) =>
          item.id === params.id &&
          item.revision === params.revision &&
          item.status === 'pending' &&
          (item.providerRef === null || item.providerRef === params.providerRef),
      );
      if (!target) {
        return null;
      }

      target.providerRef = params.providerRef;
      target.checkoutUrl = params.checkoutUrl;
      if (params.checkoutUrl === null) target.qr = null;
      else if (params.qr !== undefined) target.qr = params.qr;
      target.revision = String(Number(target.revision) + 1);
      target.status = params.status;
      target.updatedAt = new Date(params.updatedAt);
      return clonePayment(target);
    },

    async updateStatus(params) {
      const target = payments.find(
        (item) =>
          item.id === params.id && item.revision === params.revision && item.status === 'pending',
      );
      if (!target) {
        return null;
      }

      target.checkoutUrl = null;
      target.qr = null;
      target.revision = String(Number(target.revision) + 1);
      target.status = params.status;
      target.updatedAt = new Date(params.updatedAt);
      return clonePayment(target);
    },

    async cancelActiveForOrder(orderId, paymentId, updatedAt) {
      if (await fake.hasUnresolvedReceipt()) return 'unknown';
      const active = payments.filter(
        (item) =>
          item.orderId === orderId && (item.status === 'pending' || item.status === 'succeeded'),
      );
      if (active.some((item) => item.status === 'succeeded')) return 'paid';
      const target =
        active.find((item) => item.id === paymentId) ??
        active.find((item) => item.status === 'pending');
      if (!target) return 'cancelled';
      target.status = 'expired';
      target.checkoutUrl = null;
      target.qr = null;
      target.revision = String(Number(target.revision) + 1);
      target.updatedAt = new Date(updatedAt);
      return 'cancelled';
    },
  } satisfies Pick<FakePaymentsRepository, keyof FakePaymentsRepository>;
  return fake as unknown as FakePaymentsRepository;
}

function clonePayment(payment: Payment): Payment {
  return {
    ...payment,
    expiresAt: new Date(payment.expiresAt),
    createdAt: new Date(payment.createdAt),
    updatedAt: new Date(payment.updatedAt),
  };
}
