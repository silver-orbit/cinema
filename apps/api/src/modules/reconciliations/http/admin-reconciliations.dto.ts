import { pageQuerySchema } from '@/common/requests';
import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import {
  RECONCILIATION_CASE_STATUSES,
  RECONCILIATION_CLOSE_STATUSES,
  RECONCILIATION_RESOLUTIONS,
  type ReconciliationResolution,
} from '@repo/backend';
import type {
  AdminReconciliation,
  AdminReconciliationRow,
} from '../services/admin-reconciliations.service';
import { SETTLED_PAYMENT_OUTCOMES } from '../services/reconciliations.ports';

const timestamp = z.iso.datetime();

export const listAdminReconciliationsQuerySchema = z.strictObject({
  ...pageQuerySchema.shape,
  status: z.enum(RECONCILIATION_CASE_STATUSES).default('pending'),
  orderId: z.uuid().toLowerCase().optional(),
});
export type ListAdminReconciliationsQuery = z.infer<typeof listAdminReconciliationsQuerySchema>;

export const closeReconciliationBodySchema = z
  .strictObject({
    status: z.enum(RECONCILIATION_CLOSE_STATUSES),
    resolution: z.enum(RECONCILIATION_RESOLUTIONS),
    note: z
      .string()
      .trim()
      .min(1)
      .max(1000)
      .refine((value) => !value.includes('\0'), 'Must not contain a NUL character'),
  })
  .openapi('CloseReconciliationRequest');
export type CloseReconciliationBody = z.infer<typeof closeReconciliationBodySchema>;

export const adminReconciliationRowDtoSchema = z
  .object({
    reconciliationId: z.uuid(),
    status: z.enum(RECONCILIATION_CASE_STATUSES),
    reason: z.string(),
    expectedAmount: z.int().nullable(),
    receivedAmount: z.int().nullable(),
    orderId: z.uuid().nullable(),
    bookingCode: z.string().nullable(),
    cinemaName: z.string().nullable(),
    createdAt: timestamp,
  })
  .openapi('AdminReconciliationRowDto');
export type AdminReconciliationRowDto = z.infer<typeof adminReconciliationRowDtoSchema>;

export const adminReconciliationPageResponseSchema = paginatedResponseSchema(
  adminReconciliationRowDtoSchema,
  'AdminReconciliationPage',
);

export const adminReconciliationDtoSchema = adminReconciliationRowDtoSchema
  .extend({
    paymentId: z.uuid().nullable(),
    occurredAt: timestamp.nullable(),
    providerRefSuffix: z.string().max(6).nullable(),
    customerName: z.string().nullable(),
    customerEmail: z.string().nullable(),
    settledPaymentOutcome: z
      .enum(SETTLED_PAYMENT_OUTCOMES)
      .nullable()
      .describe(
        'Set to applied or refund_pending when Core already settled another receipt on this payment attempt; warn the admin not to refund twice.',
      ),
    resolution: z.enum(RECONCILIATION_RESOLUTIONS).nullable(),
    note: z.string().nullable(),
    resolvedBy: z
      .string()
      .nullable()
      .describe('Full name of the admin who closed the case; null while pending.'),
    resolvedAt: timestamp.nullable(),
  })
  .openapi('AdminReconciliationDto');
export type AdminReconciliationDto = z.infer<typeof adminReconciliationDtoSchema>;

export const adminReconciliationResponseSchema = successResponseSchema(
  adminReconciliationDtoSchema,
  'AdminReconciliationResponse',
);

const RESOLUTIONS = new Set<string>(RECONCILIATION_RESOLUTIONS);

function toResolution(value: string | null): ReconciliationResolution | null {
  if (value === null) return null;
  if (!RESOLUTIONS.has(value)) throw new Error(`Unexpected reconciliation resolution: ${value}`);
  return value as ReconciliationResolution;
}

/** Whitelist projection: never includes signatures, raw payloads or checkout URLs. */
export function toAdminReconciliationRowDto({
  reconciliation,
  order,
}: AdminReconciliationRow): AdminReconciliationRowDto {
  return {
    reconciliationId: reconciliation.id,
    status: reconciliation.status,
    reason: reconciliation.reason,
    expectedAmount: reconciliation.expectedAmount,
    receivedAmount: reconciliation.receivedAmount,
    orderId: reconciliation.orderId,
    bookingCode: order?.bookingCode ?? null,
    cinemaName: order?.cinemaName ?? null,
    createdAt: reconciliation.createdAt,
  };
}

export function toAdminReconciliationDto({
  reconciliation,
  order,
  settledPaymentOutcome,
  resolvedBy,
}: AdminReconciliation): AdminReconciliationDto {
  return {
    ...toAdminReconciliationRowDto({ reconciliation, order }),
    paymentId: reconciliation.paymentId,
    occurredAt: reconciliation.occurredAt,
    providerRefSuffix: reconciliation.providerRefSuffix,
    customerName: order?.customerName ?? null,
    customerEmail: order?.customerEmail ?? null,
    settledPaymentOutcome,
    resolution: toResolution(reconciliation.resolution),
    note: reconciliation.note,
    resolvedBy,
    resolvedAt: reconciliation.resolvedAt,
  };
}
