import type { Db } from '@repo/backend/database';
import type { Page } from '@repo/contracts';
import type { AuditLogsService } from '@/modules/audit-logs';
import { ComboException } from '../combos.errors';
import type { ListPublicCinemaCombosParams, PublicCinemaCombo } from '../model/combos.model';
import type { CombosRepository } from '../model/combos.repository';
import type { ComboCinemas } from './cinema-reader';

export class CinemaCombosService {
  constructor(
    private readonly db: Db,
    private readonly combos: CombosRepository,
    private readonly cinemas: ComboCinemas,
    private readonly audit: Pick<AuditLogsService, 'record'>,
  ) {}

  async listPublic(
    cinemaId: string,
    query: ListPublicCinemaCombosParams,
  ): Promise<Page<PublicCinemaCombo>> {
    const cinema = await this.cinemas.findById(cinemaId);
    if (!cinema || cinema.status !== 'active') {
      throw new ComboException('COMBO.NOT_FOUND', 'Cinema not found');
    }
    return this.combos.listAvailableByCinema(cinemaId, query, this.db);
  }
}
