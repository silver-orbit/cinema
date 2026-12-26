import type {
  CloseReconciliationBody,
  ReconciliationCasesQuery,
  ReconciliationDetailDto,
} from '@repo/backend';
import type { Logger } from 'pino';
import type {
  ReconciliationDecision,
  ReconciliationsRepository,
} from '../model/reconciliations.repository';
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
    const { detail, replayed } = await this.repository.transaction(async (repo) => {
      const existing = await repo.lockDecision(id);
      if (!existing) throw new ReconciliationNotFoundException();
      const replayed = existing.status !== 'pending';
      // Core may have timed out on the first answer, so the same decision succeeds again.
      if (replayed && !isSameDecision(existing, body))
        throw new ReconciliationAlreadyClosedException();
      if (!replayed && !(await repo.markClosed({ id, ...body })))
        throw new ReconciliationAlreadyClosedException();

      const detail = await repo.findDetailById(id);
      if (!detail) throw new ReconciliationNotFoundException();
      return { detail, replayed };
    });

    this.logger.info(
      {
        reconciliationId: detail.id,
        status: detail.status,
        resolution: detail.resolution,
        resolvedBy: detail.resolvedBy,
        replayed,
      },
      'Reconciliation case closed',
    );

    return detail;
  }
}

function isSameDecision(closed: ReconciliationDecision, body: CloseReconciliationBody) {
  return (
    closed.status === body.status &&
    closed.resolution === body.resolution &&
    closed.note === body.note &&
    closed.resolvedBy === body.resolvedBy
  );
}
