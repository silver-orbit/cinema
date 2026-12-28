import type { Operator } from '@/modules/audit-logs';
import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { AdminReconciliationsService } from '../services/admin-reconciliations.service';
import {
  toAdminReconciliationDto,
  toAdminReconciliationRowDto,
  type CloseReconciliationBody,
  type ListAdminReconciliationsQuery,
} from './admin-reconciliations.dto';

export class AdminReconciliationsController {
  constructor(private readonly reconciliations: AdminReconciliationsService) {}

  async list(query: ListAdminReconciliationsQuery, requestId?: string) {
    const page = await this.reconciliations.list(query, requestId);
    return PaginatedResponse.of({
      ...page,
      items: page.items.map(toAdminReconciliationRowDto),
    });
  }

  async get(id: string, requestId?: string) {
    return SuccessResponse.of(
      toAdminReconciliationDto(await this.reconciliations.get(id, requestId)),
    );
  }

  async close(id: string, body: CloseReconciliationBody, operator: Operator) {
    return SuccessResponse.of(
      toAdminReconciliationDto(await this.reconciliations.close(id, body, operator)),
    );
  }
}
