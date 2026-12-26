import { reconciliationCaseSchema, reconciliationDetailDtoSchema } from '@repo/backend';
import { paginatedResponseSchema, successResponseSchema } from '@repo/contracts';
import type { z } from 'zod';

export const reconciliationPageResponseSchema = paginatedResponseSchema(reconciliationCaseSchema);
export type ReconciliationPageResponse = z.infer<typeof reconciliationPageResponseSchema>;

export const reconciliationDetailResponseSchema = successResponseSchema(
  reconciliationDetailDtoSchema,
);
export type ReconciliationDetailResponse = z.infer<typeof reconciliationDetailResponseSchema>;
