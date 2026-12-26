import { inCinemaScope, scopeToCinema, type AuthContext } from '@/common/auth';
import { databaseNow, type DatabaseClock } from '@/db/clock';
import { ForbiddenException, ResourceNotFoundException } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import { can, type Page } from '@repo/contracts';
import type { Knex } from 'knex';
import type {
  CinemaReportItem,
  ConcessionReportItem,
  MovieReportItem,
  MovieReportSort,
  ReportFilter,
  ReportOverview,
  TimeSlotReportItem,
} from '../model/reports.model';
import type { ReportsRepository } from '../model/reports.repository';
import {
  buildOverviewByDay,
  currentBusinessDate,
  defaultReportDateRange,
  previousDateRange,
  summarizeDailyRows,
  toCinemaReportItem,
  toMovieReportItem,
  toTimeSlotReportItem,
} from './reports.policy';

const READ_ONLY_SNAPSHOT = { isolationLevel: 'repeatable read', readOnly: true } as const;

export type ReportFilterInput = {
  from?: string;
  to?: string;
  cinemaId?: string;
  movieId?: string;
};

export type MovieReportInput = ReportFilterInput & {
  sort: MovieReportSort;
  page: number;
  limit: number;
};

export type ConcessionReportInput = ReportFilterInput & {
  limit: number;
};

export class ReportsService {
  constructor(
    private readonly db: Db,
    private readonly repo: ReportsRepository,
    private readonly clock: DatabaseClock = databaseNow,
  ) {}

  /** Managers are locked to their own cinema; another one gives the same 404 as an unknown ID. */
  async withResolvedFilter<T>(
    input: ReportFilterInput,
    auth: AuthContext,
    run: (repo: ReportsRepository<Knex.Transaction>, filter: ReportFilter) => Promise<T>,
  ): Promise<T> {
    if (!can(auth.role, 'reports:read')) throw new ForbiddenException();
    const assignedCinemaId = scopeToCinema(auth);

    if (input.cinemaId !== undefined && !inCinemaScope(auth, input.cinemaId)) {
      throw new ResourceNotFoundException({ message: 'Cinema not found' });
    }

    return this.db.transaction(async (trx) => {
      const repo = this.repo.with(trx);
      if (input.cinemaId !== undefined && !(await repo.cinemaExists(input.cinemaId))) {
        throw new ResourceNotFoundException({ message: 'Cinema not found' });
      }
      const range =
        input.from && input.to
          ? { from: input.from, to: input.to }
          : defaultReportDateRange(currentBusinessDate(await this.clock(trx)));
      const filter: ReportFilter = {
        ...range,
        cinemaId: input.cinemaId ?? assignedCinemaId,
        movieId: input.movieId,
      };
      return run(repo, filter);
    }, READ_ONLY_SNAPSHOT);
  }

  getOverview(input: ReportFilterInput, auth: AuthContext): Promise<ReportOverview> {
    return this.withResolvedFilter(input, auth, async (repo, filter) => {
      const currentRange = { from: filter.from, to: filter.to };
      const previousRange = previousDateRange(currentRange);

      const allRows = await repo.aggregateByDay({
        ...filter,
        from: previousRange.from,
        to: currentRange.to,
      });

      const previousRows = allRows.filter((row) => row.showDate < currentRange.from);
      const currentRows = allRows.filter((row) => row.showDate >= currentRange.from);

      return {
        summary: summarizeDailyRows(currentRows),
        previous: {
          ...previousRange,
          summary: summarizeDailyRows(previousRows),
        },
        byDay: buildOverviewByDay(currentRange, currentRows),
      };
    });
  }

  async getCinemas(input: ReportFilterInput, auth: AuthContext): Promise<CinemaReportItem[]> {
    if (auth.role !== 'admin') throw new ForbiddenException();
    return this.withResolvedFilter(input, auth, async (repo, filter) => {
      const rows = await repo.aggregateByCinema(filter);
      return rows.map(toCinemaReportItem);
    });
  }

  getMovies(input: MovieReportInput, auth: AuthContext): Promise<Page<MovieReportItem>> {
    return this.withResolvedFilter(input, auth, async (repo, filter) => {
      const page = await repo.listByMovie({
        ...filter,
        sort: input.sort,
        page: input.page,
        limit: input.limit,
      });
      return {
        ...page,
        items: page.items.map(toMovieReportItem),
      };
    });
  }

  getTimeSlots(input: ReportFilterInput, auth: AuthContext): Promise<TimeSlotReportItem[]> {
    return this.withResolvedFilter(input, auth, async (repo, filter) => {
      const rows = await repo.aggregateByTimeSlot(filter);
      return rows.map(toTimeSlotReportItem);
    });
  }

  getConcessions(input: ConcessionReportInput, auth: AuthContext): Promise<ConcessionReportItem[]> {
    return this.withResolvedFilter(input, auth, (repo, filter) =>
      repo.listTopConcessions({
        ...filter,
        limit: input.limit,
      }),
    );
  }
}
