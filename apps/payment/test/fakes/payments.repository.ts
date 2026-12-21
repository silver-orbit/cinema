import { randomUUID } from 'node:crypto';
import type { PaymentsRepository } from '@/model/payments.repository';
import type { Payment } from '@/model/payments.model';
import { ProviderOrderCodeCollisionException } from '@/payments.errors';

export type FakePaymentsRepository = PaymentsRepository & {
  readonly payments: Payment[];
};

export function createFakePaymentsRepository(
  initialPayments: readonly Payment[] = [],
): FakePaymentsRepository {
  const payments: Payment[] = initialPayments.map(clonePayment);

  const fake = {
    payments,

    async findByReference(provider, reference) {
      return (
        payments.find((row) => row.provider === provider && row.providerOrderCode === reference) ??
        null
      );
    },
    async settlePending(id, provider, status) {
      const row = payments.find(
        (row) =>
          row.id === id &&
          row.provider === provider &&
          row.status === 'pending' &&
          row.expiresAt > new Date(),
      );
      if (!row) return null;
      row.status = status;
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

      if (
        payments.some(
          (item) =>
            item.provider === input.provider && item.providerOrderCode === input.providerOrderCode,
        )
      ) {
        throw new ProviderOrderCodeCollisionException();
      }

      const created: Payment = {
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
        createdAt: new Date(input.now),
        updatedAt: new Date(input.now),
      };
      payments.push(created);
      return { payment: clonePayment(created), created: true };
    },

    async attachProviderLink(params) {
      const target = payments.find(
        (item) =>
          item.id === params.id &&
          item.status === 'pending' &&
          (item.providerRef === null || item.providerRef === params.providerRef),
      );
      if (!target) {
        return null;
      }

      target.providerRef = params.providerRef;
      target.checkoutUrl = params.checkoutUrl;
      if (params.qr !== undefined) target.qr = params.qr;
      target.status = params.status;
      target.updatedAt = new Date(params.updatedAt);
      return clonePayment(target);
    },

    async updateStatus(params) {
      const target = payments.find((item) => item.id === params.id && item.status === 'pending');
      if (!target) {
        return null;
      }

      target.status = params.status;
      target.updatedAt = new Date(params.updatedAt);
      return clonePayment(target);
    },
  } satisfies Pick<FakePaymentsRepository, keyof FakePaymentsRepository>;
  return fake as FakePaymentsRepository;
}

function clonePayment(payment: Payment): Payment {
  return {
    ...payment,
    expiresAt: new Date(payment.expiresAt),
    createdAt: new Date(payment.createdAt),
    updatedAt: new Date(payment.updatedAt),
  };
}
