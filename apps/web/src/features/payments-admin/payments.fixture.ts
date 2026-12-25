import { ApiError } from '@/api/client';
import {
  fixtureOrder,
  fixtureOrderByStatus,
  type AdminOrderDetail,
  type AdminOrderStatus,
} from '@/features/orders-admin/orders.fixture';

// Provisional shapes until #214 publishes the payment reconciliation API contract.
export type PaymentAttemptStatus = 'pending' | 'succeeded' | 'failed' | 'expired' | 'cancelled';
export type ReconciliationState = 'matched' | 'late_payment' | 'needs_review' | 'awaiting_payment';
export type RefundStatus = 'none' | 'requested' | 'processing' | 'succeeded' | 'failed';

export type PaymentCaseRow = {
  orderId: string;
  bookingCode: string;
  cinemaName: string;
  orderStatus: AdminOrderStatus;
  attemptCount: number;
  latestAttemptStatus: PaymentAttemptStatus;
  reconciliation: ReconciliationState;
  refundStatus: RefundStatus;
  /** VND */
  amount: number;
  updatedAt: string;
};

export type PaymentAttempt = {
  /** Internal id — provider references are never shown in full. */
  paymentId: string;
  /** Last 6 characters of the provider reference only. */
  providerRefSuffix: string;
  provider: 'PAYOS' | 'MOCK';
  status: PaymentAttemptStatus;
  amount: number;
  createdAt: string;
  paidAt: string | null;
  expiredAt: string | null;
  /** Minutes the payment arrived after the order expired/cancelled, if any. */
  lateByMinutes: number | null;
};

export type PaymentEvent = {
  at: string;
  type:
    | 'attempt_created'
    | 'webhook_received'
    | 'reconciled'
    | 'flagged'
    | 'refund_requested'
    | 'refund_succeeded'
    | 'refund_failed';
  summary: string;
};

export type PaymentCaseDetail = PaymentCaseRow & {
  attempts: PaymentAttempt[];
  reviewReasons: string[];
  refund: {
    status: RefundStatus;
    amount: number;
    requestedAt: string;
    completedAt: string | null;
    failureReason: string | null;
  } | null;
  events: PaymentEvent[];
};

export type PaymentCasesQuery = {
  /** Normalized booking code (contains match). */
  q?: string;
  status?:
    | 'needs_review'
    | 'late_payment'
    | 'awaiting_payment'
    | 'refund_pending'
    | 'refund_failed'
    | 'refunded'
    | 'matched';
  page: number;
  pageSize?: number;
};

// Demo cases sit on real orders-fixture orders so "View order" links round-trip.
const DEMO_ORDERS = {
  MULTI_ATTEMPT: fixtureOrderByStatus('paid'),
  LATE_PAYMENT: fixtureOrderByStatus('expired'),
  REFUND_FAILED: fixtureOrderByStatus('cancelled'),
  REFUND_SUCCEEDED: fixtureOrderByStatus('cancelled', 1),
  AMOUNT_MISMATCH: fixtureOrderByStatus('paid', 1),
  PENDING: fixtureOrderByStatus('pending_payment'),
} as const;

/** Demo cases covering every reconciliation/refund state. */
export const DEMO_PAYMENT_CASES = Object.fromEntries(
  Object.entries(DEMO_ORDERS).map(([k, o]) => [
    k,
    { orderId: o.orderId, bookingCode: o.bookingCode },
  ]),
) as Record<keyof typeof DEMO_ORDERS, { orderId: string; bookingCode: string }>;

const NOW = Date.now();
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

function attempt(
  a: Partial<PaymentAttempt> & Pick<PaymentAttempt, 'paymentId' | 'status'>,
): PaymentAttempt {
  return {
    providerRefSuffix: 'X4F2Q9',
    provider: 'PAYOS',
    amount: 0,
    createdAt: ago(60),
    paidAt: null,
    expiredAt: null,
    lateByMinutes: null,
    ...a,
  };
}

function ev(at: string, type: PaymentEvent['type'], summary: string): PaymentEvent {
  return { at, type, summary };
}

const base: Omit<
  PaymentCaseDetail,
  | 'orderId'
  | 'bookingCode'
  | 'cinemaName'
  | 'orderStatus'
  | 'attempts'
  | 'reviewReasons'
  | 'refund'
  | 'events'
> = {
  attemptCount: 1,
  latestAttemptStatus: 'succeeded',
  reconciliation: 'matched',
  refundStatus: 'none',
  amount: 0,
  updatedAt: ago(10),
};

function makeCase(
  order: AdminOrderDetail,
  patch: Partial<PaymentCaseDetail> & Pick<PaymentCaseDetail, 'attempts' | 'events'>,
): PaymentCaseDetail {
  return {
    ...base,
    orderId: order.orderId,
    bookingCode: order.bookingCode,
    cinemaName: order.cinemaName,
    orderStatus: order.status,
    amount: order.totalAmount,
    reviewReasons: [],
    refund: null,
    ...patch,
  };
}

const DEMO: PaymentCaseDetail[] = [
  makeCase(DEMO_ORDERS.MULTI_ATTEMPT, {
    attemptCount: 3,
    amount: 250000,
    attempts: [
      attempt({
        paymentId: 'pm-001-a',
        status: 'expired',
        amount: 250000,
        createdAt: ago(300),
        expiredAt: ago(240),
        providerRefSuffix: 'K7M2PD',
      }),
      attempt({
        paymentId: 'pm-001-b',
        status: 'failed',
        amount: 250000,
        createdAt: ago(180),
        providerRefSuffix: 'Q3V8TZ',
      }),
      attempt({
        paymentId: 'pm-001-c',
        status: 'succeeded',
        amount: 250000,
        createdAt: ago(90),
        paidAt: ago(80),
        providerRefSuffix: 'F9R2WL',
      }),
    ],
    events: [
      ev(ago(300), 'attempt_created', 'Payment attempt #1 created (PAYOS)'),
      ev(ago(240), 'webhook_received', 'Attempt #1 expired at the provider'),
      ev(ago(180), 'attempt_created', 'Payment attempt #2 created (PAYOS)'),
      ev(ago(170), 'webhook_received', 'Attempt #2 failed'),
      ev(ago(90), 'attempt_created', 'Payment attempt #3 created (PAYOS)'),
      ev(ago(80), 'webhook_received', 'Attempt #3 paid'),
      ev(ago(79), 'reconciled', 'Payment matched to the order'),
    ],
  }),
  makeCase(DEMO_ORDERS.LATE_PAYMENT, {
    latestAttemptStatus: 'succeeded',
    reconciliation: 'late_payment',
    refundStatus: 'processing',
    amount: 120000,
    reviewReasons: ['Paid after order expired'],
    attempts: [
      attempt({
        paymentId: 'pm-002-a',
        status: 'succeeded',
        amount: 120000,
        createdAt: ago(200),
        paidAt: ago(30),
        lateByMinutes: 45,
        providerRefSuffix: 'B6T1XN',
      }),
    ],
    refund: {
      status: 'processing',
      amount: 120000,
      requestedAt: ago(20),
      completedAt: null,
      failureReason: null,
    },
    events: [
      ev(ago(200), 'attempt_created', 'Payment attempt #1 created (PAYOS)'),
      ev(ago(90), 'webhook_received', 'Order expired while the payment was open'),
      ev(ago(30), 'webhook_received', 'Attempt #1 paid — after the order expired'),
      ev(ago(29), 'flagged', 'Flagged as a late payment for review'),
      ev(ago(20), 'refund_requested', 'Refund of 120.000 ₫ requested'),
    ],
  }),
  makeCase(DEMO_ORDERS.REFUND_FAILED, {
    refundStatus: 'failed',
    amount: 320000,
    reviewReasons: ['Refund failed — needs manual handling'],
    attempts: [
      attempt({
        paymentId: 'pm-003-a',
        status: 'succeeded',
        amount: 320000,
        createdAt: ago(400),
        paidAt: ago(390),
        providerRefSuffix: 'M8C4HE',
      }),
    ],
    refund: {
      status: 'failed',
      amount: 320000,
      requestedAt: ago(100),
      completedAt: null,
      failureReason: 'Provider rejected the refund — retry or process manually',
    },
    events: [
      ev(ago(400), 'attempt_created', 'Payment attempt #1 created (MOCK)'),
      ev(ago(390), 'webhook_received', 'Attempt #1 paid'),
      ev(ago(389), 'reconciled', 'Payment matched to the order'),
      ev(ago(100), 'refund_requested', 'Refund of 320.000 ₫ requested'),
      ev(ago(95), 'refund_failed', 'Provider rejected the refund'),
    ],
  }),
  makeCase(DEMO_ORDERS.REFUND_SUCCEEDED, {
    refundStatus: 'succeeded',
    amount: 90000,
    attempts: [
      attempt({
        paymentId: 'pm-004-a',
        status: 'succeeded',
        amount: 90000,
        createdAt: ago(500),
        paidAt: ago(490),
        provider: 'MOCK',
        providerRefSuffix: 'D2P7SK',
      }),
    ],
    refund: {
      status: 'succeeded',
      amount: 90000,
      requestedAt: ago(150),
      completedAt: ago(140),
      failureReason: null,
    },
    events: [
      ev(ago(500), 'attempt_created', 'Payment attempt #1 created (MOCK)'),
      ev(ago(490), 'webhook_received', 'Attempt #1 paid'),
      ev(ago(489), 'reconciled', 'Payment matched to the order'),
      ev(ago(150), 'refund_requested', 'Refund of 90.000 ₫ requested'),
      ev(ago(140), 'refund_succeeded', 'Refund completed by the provider'),
    ],
  }),
  makeCase(DEMO_ORDERS.AMOUNT_MISMATCH, {
    reconciliation: 'needs_review',
    amount: 200000,
    reviewReasons: ['Amount differs from order total'],
    attempts: [
      attempt({
        paymentId: 'pm-005-a',
        status: 'succeeded',
        amount: 200000,
        createdAt: ago(120),
        paidAt: ago(110),
        providerRefSuffix: 'T5W9AQ',
      }),
    ],
    events: [
      ev(ago(120), 'attempt_created', 'Payment attempt #1 created (PAYOS)'),
      ev(ago(110), 'webhook_received', 'Attempt #1 paid'),
      ev(ago(109), 'flagged', 'Flagged: paid amount differs from the order total'),
    ],
  }),
  makeCase(DEMO_ORDERS.PENDING, {
    latestAttemptStatus: 'pending',
    reconciliation: 'awaiting_payment',
    amount: 150000,
    attempts: [
      attempt({
        paymentId: 'pm-006-a',
        status: 'pending',
        amount: 150000,
        createdAt: ago(15),
        providerRefSuffix: 'J3N6VF',
      }),
    ],
    events: [ev(ago(15), 'attempt_created', 'Payment attempt #1 created (PAYOS)')],
  }),
];

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 * t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ATTEMPT_STATUSES: PaymentAttemptStatus[] = [
  'succeeded',
  'succeeded',
  'failed',
  'expired',
  'pending',
];

// generated cases reuse the orders a demo case didn't claim
const claimed = new Set(Object.values(DEMO_ORDERS).map((o) => o.orderId));
let orderCursor = 0;
function nextOrder(): AdminOrderDetail {
  while (claimed.has(fixtureOrder(orderCursor).orderId)) orderCursor += 1;
  const order = fixtureOrder(orderCursor);
  claimed.add(order.orderId);
  orderCursor += 1;
  return order;
}

function generated(index: number): PaymentCaseDetail {
  const rng = mulberry32(202613 + index * 131);
  const order = nextOrder();
  const status = ATTEMPT_STATUSES[Math.floor(rng() * ATTEMPT_STATUSES.length)];
  const attempts = [
    attempt({
      paymentId: `pm-g-${index}-a`,
      status,
      amount: 90000 + Math.floor(rng() * 6) * 30000,
      createdAt: ago(Math.floor(rng() * 4000) + 30),
      paidAt: status === 'succeeded' ? ago(Math.floor(rng() * 2000)) : null,
      providerRefSuffix: `G${String(index).padStart(4, '0')}Z`,
    }),
  ];
  return makeCase(order, {
    latestAttemptStatus: status,
    reconciliation: status === 'succeeded' ? 'matched' : 'awaiting_payment',
    amount: attempts[0].amount,
    updatedAt: ago(Math.floor(rng() * 3000)),
    attempts,
    events: [ev(attempts[0].createdAt, 'attempt_created', 'Payment attempt #1 created (PAYOS)')],
  });
}

const DETAILS: PaymentCaseDetail[] = [
  ...DEMO,
  ...Array.from({ length: 24 }, (_, i) => generated(i)),
];

const delay = () => new Promise((resolve) => setTimeout(resolve, 300));
const norm = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

function matchesStatus(row: PaymentCaseRow, status: NonNullable<PaymentCasesQuery['status']>) {
  switch (status) {
    case 'needs_review':
      return row.reconciliation === 'needs_review';
    case 'late_payment':
      return row.reconciliation === 'late_payment';
    case 'matched':
      return row.reconciliation === 'matched';
    case 'awaiting_payment':
      return row.reconciliation === 'awaiting_payment';
    case 'refund_pending':
      return row.refundStatus === 'requested' || row.refundStatus === 'processing';
    case 'refund_failed':
      return row.refundStatus === 'failed';
    case 'refunded':
      return row.refundStatus === 'succeeded';
  }
}

export async function listPaymentCases(
  query: PaymentCasesQuery,
): Promise<{ data: PaymentCaseRow[]; meta: { page: number; pageSize: number; total: number } }> {
  await delay();
  const pageSize = query.pageSize ?? 10;
  const needle = query.q ? norm(query.q) : '';
  const filtered = DETAILS.filter((row) => {
    if (needle && !norm(row.bookingCode).includes(needle)) return false;
    if (query.status && !matchesStatus(row, query.status)) return false;
    return true;
  }).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));

  const total = filtered.length;
  const page = Math.min(query.page, Math.max(1, Math.ceil(total / pageSize) || 1));
  const start = (page - 1) * pageSize;
  return {
    data: filtered
      .slice(start, start + pageSize)
      .map(
        ({
          orderId,
          bookingCode,
          cinemaName,
          orderStatus,
          attemptCount,
          latestAttemptStatus,
          reconciliation,
          refundStatus,
          amount,
          updatedAt,
        }) => ({
          orderId,
          bookingCode,
          cinemaName,
          orderStatus,
          attemptCount,
          latestAttemptStatus,
          reconciliation,
          refundStatus,
          amount,
          updatedAt,
        }),
      ),
    meta: { page, pageSize, total },
  };
}

export async function getPaymentCase(orderId: string): Promise<PaymentCaseDetail> {
  await delay();
  const found = DETAILS.find((c) => c.orderId === orderId);
  if (!found) throw new ApiError(404, 'PAYMENT.NOT_FOUND', 'Payment case not found');
  return found;
}
