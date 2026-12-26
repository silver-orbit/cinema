import type {
  CloseReconciliationBody,
  ReconciliationCasesQuery,
  ReconciliationDetailDto,
} from '@repo/backend';
import type { Logger } from 'pino';
import type { ReconciliationsRepository } from '../model/reconciliations.repository';
import {
  ReconciliationAlreadyClosedException,
  ReconciliationNotFoundException,
} from '../payments.errors';

export class ReconciliationsService {
  constructor(
    private readonly repository: ReconciliationsRepository,
    private readonly logger: Logger,
  ) {}

  list(query: ReconciliationCasesQuery) {
    return this.repository.list(query);
  }

  async getById(id: string): Promise<ReconciliationDetailDto> {
    const detail = await this.repository.findDetailById(id);
    if (!detail) throw new ReconciliationNotFoundException();
    return detail;
  }

  async close(id: string, body: CloseReconciliationBody): Promise<ReconciliationDetailDto> {
    const detail = await this.repository.transaction(async (repo) => {
      const existing = await repo.findStatusForUpdate(id);
      if (!existing) throw new ReconciliationNotFoundException();
      if (existing.status !== 'pending') throw new ReconciliationAlreadyClosedException();

      const updated = await repo.markClosed({
        id,
        status: body.status,
        resolution: body.resolution,
        note: body.note,
        resolvedBy: body.resolvedBy,
      });
      if (!updated) throw new ReconciliationAlreadyClosedException();

      const closed = await repo.findDetailById(id);
      if (!closed) throw new ReconciliationNotFoundException();
      return closed;
    });

    this.logger.info(
      {
        reconciliationId: detail.id,
        status: detail.status,
        resolution: detail.resolution,
        resolvedBy: detail.resolvedBy,
      },
      'Reconciliation case closed',
    );

    return detail;
  }
}
