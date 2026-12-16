import { pageQuerySchema } from '@/common/requests';
import { paginatedResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import { AUDIT_ACTIONS, AUDIT_TARGET_TYPES } from '../model/audit-logs.model';
import type { AuditLogWithActor } from '../services/audit-logs.service';

const timeSchema = z.iso
  .datetime({ offset: true })
  .transform((value) => new Date(value))
  .optional()
  .openapi({
    type: 'string',
    format: 'date-time',
    description: 'ISO 8601 time with `Z` or an offset, inclusive.',
  });

export const listAuditLogsQuerySchema = pageQuerySchema
  .extend({
    actorId: z.uuid().optional(),
    action: z.enum(AUDIT_ACTIONS).optional(),
    targetType: z.enum(AUDIT_TARGET_TYPES).optional(),
    targetId: z.uuid().optional(),
    from: timeSchema,
    to: timeSchema,
  })
  .refine(({ from, to }) => !from || !to || from <= to, {
    message: 'Must not be after `to`',
    path: ['from'],
  });
export type ListAuditLogsQuery = z.infer<typeof listAuditLogsQuerySchema>;

const auditLogDtoSchema = z
  .object({
    id: z.uuid(),
    actor: z.object({ id: z.uuid(), email: z.email(), fullName: z.string() }),
    action: z.enum(AUDIT_ACTIONS),
    targetType: z.enum(AUDIT_TARGET_TYPES),
    targetId: z.uuid().nullable(),
    targetKey: z.string().nullable(),
    cinemaId: z.uuid().nullable(),
    changes: z
      .record(z.string(), z.array(z.unknown()).length(2))
      .nullable()
      .openapi({
        description: 'Changed fields as `{ field: [old, new] }`.',
        example: { fullName: ['An', 'Binh'] },
      }),
    reason: z.string().nullable(),
    ipAddress: z.string().nullable(),
    requestId: z.string().nullable(),
    createdAt: z.iso.datetime(),
  })
  .openapi('AuditLog');
type AuditLogDto = z.infer<typeof auditLogDtoSchema>;

export const auditLogPageResponseSchema = paginatedResponseSchema(
  auditLogDtoSchema,
  'AuditLogPage',
);
export type AuditLogPageResponse = z.infer<typeof auditLogPageResponseSchema>;

export function toAuditLogDto(log: AuditLogWithActor): AuditLogDto {
  return {
    id: log.id,
    actor: { id: log.actor.id, email: log.actor.email, fullName: log.actor.fullName },
    action: log.action,
    targetType: log.targetType,
    targetId: log.targetId,
    targetKey: log.targetKey,
    cinemaId: log.cinemaId,
    changes: log.changes,
    reason: log.reason,
    ipAddress: log.ipAddress,
    requestId: log.requestId,
    createdAt: log.createdAt.toISOString(),
  };
}
