import type { Knex } from 'knex';

export type ComboCinemaStatus = 'draft' | 'active' | 'inactive' | 'closed';

export type ComboCinema = {
  id: string;
  status: ComboCinemaStatus;
};

export interface ComboCinemas {
  findById(id: string): Promise<ComboCinema | undefined>;
  lockById(
    trx: Knex.Transaction,
    id: string,
    mode?: 'share' | 'update',
  ): Promise<ComboCinema | undefined>;
}
