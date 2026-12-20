import { PaginatedResponse } from '@repo/contracts';
import type { AuditLogsService } from '../services/audit-logs.service';
import {
  toAuditLogDto,
  type AuditLogPageResponse,
  type ListAuditLogsQuery,
} from './audit-logs.dto';

export class AdminAuditLogsController {
  constructor(private readonly auditLogs: AuditLogsService) {}

  async list(query: ListAuditLogsQuery): Promise<AuditLogPageResponse> {
    const page = await this.auditLogs.list(query);
    return PaginatedResponse.of({ ...page, items: page.items.map(toAuditLogDto) });
  }
}
