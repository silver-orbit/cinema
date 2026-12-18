import type { Knex } from 'knex';

export type ConcessionCinemaStatus = 'draft' | 'active' | 'inactive' | 'closed';

export type ConcessionCinema = {
  id: string;
  status: ConcessionCinemaStatus;
};

export interface ConcessionCinemas {
  findById(id: string): Promise<ConcessionCinema | undefined>;
  lockById(
    trx: Knex.Transaction,
    id: string,
    mode?: 'share' | 'update',
  ): Promise<ConcessionCinema | undefined>;
}
