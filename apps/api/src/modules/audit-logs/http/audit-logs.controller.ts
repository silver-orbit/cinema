import { PaginatedResponse } from '@repo/contracts';
import {
  toAuditLogDto,
  type AuditLogPageResponse,
  type ListAuditLogsQuery,
} from './audit-logs.dto';
import type { AuditLogsService } from '../services/audit-logs.service';

export class AuditLogsController {
  constructor(private readonly auditLogs: AuditLogsService) {}

  async list(query: ListAuditLogsQuery): Promise<AuditLogPageResponse> {
    const page = await this.auditLogs.list(query);
    return PaginatedResponse.of({ ...page, items: page.items.map(toAuditLogDto) });
  }
}
