import type { CloseReconciliationBody, ReconciliationCasesQuery } from '@repo/backend';
import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { ReconciliationsService } from '../services/reconciliations.service';
import type {
  ReconciliationDetailResponse,
  ReconciliationPageResponse,
} from './reconciliations.dto';

export class ReconciliationsController {
  constructor(private readonly reconciliations: ReconciliationsService) {}

  async list(query: ReconciliationCasesQuery): Promise<ReconciliationPageResponse> {
    return PaginatedResponse.of(await this.reconciliations.list(query));
  }

  async getById(id: string): Promise<ReconciliationDetailResponse> {
    return SuccessResponse.of(await this.reconciliations.getById(id));
  }

  async close(id: string, body: CloseReconciliationBody): Promise<ReconciliationDetailResponse> {
    return SuccessResponse.of(await this.reconciliations.close(id, body));
  }
}
