import { randomUUID } from 'node:crypto';
import {
  ProviderOrderCodeCollisionException,
  type Payment,
  type PaymentsRepositoryPort,
} from '@/modules/payments';

export type FakePaymentsRepository = PaymentsRepositoryPort & {
  readonly payments: Payment[];
};

export function createFakePaymentsRepository(
  initialPayments: readonly Payment[] = [],
): FakePaymentsRepository {
  const payments: Payment[] = initialPayments.map(clonePayment);

  return {
    payments,

    async findActiveByOrderId(orderId) {
      const active = payments
        .filter(
          (item) =>
            item.orderId === orderId &&
            (item.status === 'pending' || item.status === 'succeeded'),
        )
        .sort(
          (a, b) =>
            b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id),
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

      if (payments.some((item) => item.providerOrderCode === input.providerOrderCode)) {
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
        status: 'pending',
        expiresAt: new Date(input.expiresAt),
        createdAt: new Date(input.now),
        updatedAt: new Date(input.now),
      };
      payments.push(created);
      return { payment: clonePayment(created), created: true };
    },

    async attachProviderLink(params) {
      const target = payments.find((item) => item.id === params.id);
      if (!target) {
        throw new Error(`Payment ${params.id} not found`);
      }

      target.providerRef = params.providerRef;
      target.checkoutUrl = params.checkoutUrl;
      target.status = params.status;
      target.updatedAt = new Date(params.updatedAt);
      return clonePayment(target);
    },

    async updateStatus(params) {
      const target = payments.find((item) => item.id === params.id);
      if (!target) {
        throw new Error(`Payment ${params.id} not found`);
      }

      target.status = params.status;
      target.updatedAt = new Date(params.updatedAt);
      return clonePayment(target);
    },
  };
}

function clonePayment(payment: Payment): Payment {
  return {
    ...payment,
    expiresAt: new Date(payment.expiresAt),
    createdAt: new Date(payment.createdAt),
    updatedAt: new Date(payment.updatedAt),
  };
}
