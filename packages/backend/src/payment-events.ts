import { z } from 'zod';
import { MAX_PAYMENT_AMOUNT_VND, PAYMENT_STATUSES } from './payments';

export const PAYMENT_EVENT_OUTCOMES = ['applied', 'ignored', 'review', 'refund_pending'] as const;
/** Why Core returns a whole receipt instead of applying it. The refund mail explains each one. */
export const LATE_PAYMENT_REASONS = [
  'order_expired',
  'order_cancelled',
  'seats_released',
  'additional_payment',
] as const;
export type LatePaymentReason = (typeof LATE_PAYMENT_REASONS)[number];
export const RECONCILIATION_STATUSES = [
  'verified',
  'missing_data',
  'partial_payment',
  'needs_reconciliation',
  'ignored_stale',
] as const;
export const RELAY_STATUSES = ['not_required', 'pending', 'relayed', 'failed'] as const;
export const PAYMENT_EVENT_SKEW_SECONDS = 300;

export const paymentEventHeadersSchema = z.object({
  'x-api-key': z.string().min(1),
  'x-event-id': z.uuidv4(),
  'x-timestamp': z.string().regex(/^[1-9]\d{9}$/),
  'x-signature': z.string().regex(/^[a-f0-9]{64}$/),
});
const fields = {
  eventId: z.uuidv4(),
  paymentId: z.uuid(),
  orderId: z.uuid(),
  currency: z.literal('VND'),
  occurredAt: z.iso.datetime({ offset: true }),
};
export const paymentEventSchema = z.discriminatedUnion('status', [
  z.strictObject({
    ...fields,
    status: z.literal('succeeded'),
    amount: z.int().positive().max(MAX_PAYMENT_AMOUNT_VND),
  }),
  z.strictObject({ ...fields, status: z.enum(['failed', 'expired']), amount: z.literal(0) }),
]);
export const paymentEventAckSchema = z.strictObject({
  eventId: fields.eventId,
  outcome: z.enum(PAYMENT_EVENT_OUTCOMES),
  duplicate: z.boolean(),
});
export type PaymentEvent = z.infer<typeof paymentEventSchema>;
export type PaymentEventAck = z.infer<typeof paymentEventAckSchema>;
export type PaymentEventHeaders = z.infer<typeof paymentEventHeadersSchema>;

// Read-only projections exclude provider payloads, checkout URLs and credentials.
export const paymentAttemptSchema = z.strictObject({
  paymentId: fields.paymentId,
  orderId: fields.orderId,
  amount: z.int().positive().max(MAX_PAYMENT_AMOUNT_VND),
  status: z.enum(PAYMENT_STATUSES),
  provider: z.string().min(1),
  providerRefSuffix: z.string().max(6).nullable(),
  // What the bank printed on the receipt. Staff check it to know that a caller is the payer.
  transferNote: z.string().min(1).nullable(),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
});
export const paymentEventHistorySchema = z.strictObject({
  // Legacy provider rows can lack a UUID or a matching payment.
  eventId: fields.eventId.nullable(),
  paymentId: fields.paymentId.nullable(),
  orderId: fields.orderId.nullable(),
  amount: z.int().nonnegative().nullable(),
  currency: z.string().nullable(),
  occurredAt: fields.occurredAt.nullable(),
  receivedAt: z.iso.datetime(),
  reconciliationStatus: z.enum(RECONCILIATION_STATUSES),
  reconciliationReason: z.string().nullable(),
  relayStatus: z.enum(RELAY_STATUSES),
  relayOutcome: paymentEventAckSchema.shape.outcome.nullable(),
});
export type PaymentAttempt = z.infer<typeof paymentAttemptSchema>;
export type PaymentEventHistory = z.infer<typeof paymentEventHistorySchema>;

const page = {
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};
export const paymentAttemptsQuerySchema = z.strictObject({
  ...page,
  orderId: fields.orderId,
});
export const paymentEventsQuerySchema = z.strictObject({
  ...page,
  eventId: fields.eventId.optional(),
  paymentId: fields.paymentId.optional(),
  reconciliationStatus: paymentEventHistorySchema.shape.reconciliationStatus.optional(),
  relayStatus: paymentEventHistorySchema.shape.relayStatus.optional(),
});
export type PaymentAttemptsQuery = z.infer<typeof paymentAttemptsQuerySchema>;
export type PaymentEventsQuery = z.infer<typeof paymentEventsQuerySchema>;

// An event's verification result and an operator's decision have different lifetimes.
export const RECONCILIATION_CASE_STATUSES = ['pending', 'resolved', 'dismissed'] as const;
export type ReconciliationCaseStatus = (typeof RECONCILIATION_CASE_STATUSES)[number];

export const RECONCILIATION_CLOSE_STATUSES = ['resolved', 'dismissed'] as const;
export type ReconciliationCloseStatus = (typeof RECONCILIATION_CLOSE_STATUSES)[number];

const reconciliationCaseFields = {
  id: z.uuid(),
  eventId: z.string().min(1).max(100),
  paymentId: fields.paymentId.nullable(),
  orderId: fields.orderId.nullable(),
  reason: z.string().trim().min(1),
  expectedAmount: z.int().positive().nullable(),
  receivedAmount: z.int().nonnegative().nullable(),
  status: z.enum(RECONCILIATION_CASE_STATUSES),
  resolution: z.string().trim().min(1).nullable(),
  note: z.string().nullable(),
  resolvedBy: z.uuid().nullable(),
  resolvedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
};

function hasValidReconciliationDecision(row: {
  status: ReconciliationCaseStatus;
  resolution: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  createdAt: string;
}) {
  const decision = [row.resolution, row.resolvedBy, row.resolvedAt];
  if (row.status === 'pending') return decision.every((value) => value === null);
  return (
    decision.every((value) => value !== null) &&
    row.resolvedAt !== null &&
    Date.parse(row.resolvedAt) >= Date.parse(row.createdAt)
  );
}

export const reconciliationCaseSchema = z
  .strictObject(reconciliationCaseFields)
  .refine((row) => row.paymentId === null || row.orderId !== null, { path: ['orderId'] })
  .refine(hasValidReconciliationDecision, { path: ['resolution'] });
export type ReconciliationCase = z.infer<typeof reconciliationCaseSchema>;

export const reconciliationDetailDtoSchema = z
  .strictObject({
    ...reconciliationCaseFields,
    occurredAt: z.iso.datetime().nullable(),
    providerRefSuffix: z.string().max(6).nullable(),
  })
  .refine((row) => row.paymentId === null || row.orderId !== null, { path: ['orderId'] })
  .refine(hasValidReconciliationDecision, { path: ['resolution'] });
export type ReconciliationDetailDto = z.infer<typeof reconciliationDetailDtoSchema>;

export const RECONCILIATION_RESOLUTIONS = ['refunded', 'customer_contacted', 'no_action'] as const;
export type ReconciliationResolution = (typeof RECONCILIATION_RESOLUTIONS)[number];

/** Contracts of `/api/v1/internal/reconciliations` (scopes `payments:read`, `reconciliations:close`). */
export const reconciliationParamsSchema = z.strictObject({
  id: z.uuid(),
});
export type ReconciliationParams = z.infer<typeof reconciliationParamsSchema>;

export const reconciliationCasesQuerySchema = z.strictObject({
  ...page,
  status: z.enum(RECONCILIATION_CASE_STATUSES).default('pending'),
  orderId: fields.orderId.optional(),
});
export type ReconciliationCasesQuery = z.infer<typeof reconciliationCasesQuerySchema>;
export const closeReconciliationSchema = z.strictObject({
  status: z.enum(RECONCILIATION_CLOSE_STATUSES),
  resolution: z.enum(RECONCILIATION_RESOLUTIONS),
  note: z.string().trim().min(1).max(1000),
});
export type CloseReconciliation = z.infer<typeof closeReconciliationSchema>;
/** Core adds the signed-in admin; it is never read from the browser request. */
export const closeReconciliationBodySchema = closeReconciliationSchema.extend({
  resolvedBy: z.uuid(),
});
export type CloseReconciliationBody = z.infer<typeof closeReconciliationBodySchema>;
