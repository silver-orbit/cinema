import { defineRoutes, route } from '@/common/http';
import type { AuditLogsController } from './audit-logs.controller';
import { auditLogPageResponseSchema, listAuditLogsQuerySchema } from './audit-logs.dto';

export function auditLogsRoutes(auditLogs: AuditLogsController) {
  return defineRoutes('/audit-logs', 'Audit logs', [
    route({
      method: 'get',
      path: '/',
      operationId: 'listAuditLogs',
      summary: 'List employee actions, newest first (admin)',
      access: 'audit-logs:read',
      request: { query: listAuditLogsQuerySchema },
      response: auditLogPageResponseSchema,
      handler: ({ query }) => auditLogs.list(query),
    }),
  ]);
}
