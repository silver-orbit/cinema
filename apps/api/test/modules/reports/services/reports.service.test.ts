import type { AuthContext } from '@/common/auth';
import type {
  CinemaReportRow,
  ConcessionReportItem,
  ConcessionReportParams,
  DailyReportRow,
  MovieReportParams,
  MovieReportRow,
  ReportFilter,
  TimeSlotReportRow,
} from '@/modules/reports/model/reports.model';
import type { ReportsRepository } from '@/modules/reports/model/reports.repository';
import { ReportsService } from '@/modules/reports/services/reports.service';
import { ForbiddenException, ResourceNotFoundException } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import { describe, expect, it, vi } from 'vitest';

const CINEMA_A = '11111111-1111-4111-8111-111111111111';
const CINEMA_B = '22222222-2222-4222-8222-222222222222';
const MOVIE_1 = '33333333-3333-4333-8333-333333333333';

const adminAuth: AuthContext = {
  userId: 'aaaa0000-0000-4000-8000-000000000001',
  sessionId: 'bbbb0000-0000-4000-8000-000000000001',
  role: 'admin',
};

const managerAuth: AuthContext = {
  userId: 'aaaa0000-0000-4000-8000-000000000002',
  sessionId: 'bbbb0000-0000-4000-8000-000000000002',
  role: 'manager',
  cinemaId: CINEMA_A,
};

const staffAuth: AuthContext = {
  userId: 'aaaa0000-0000-4000-8000-000000000003',
  sessionId: 'bbbb0000-0000-4000-8000-000000000003',
  role: 'staff',
  cinemaId: CINEMA_A,
};

function createFakeService(options?: {
  rows?: DailyReportRow[];
  cinemaRows?: CinemaReportRow[];
  movieRows?: MovieReportRow[];
  movieTotal?: number;
  timeSlotRows?: TimeSlotReportRow[];
  concessionItems?: ConcessionReportItem[];
  cinemaExists?: boolean;
  now?: Date;
}) {
  const aggregateByDay = vi.fn(async (_filter: ReportFilter) => options?.rows ?? []);
  const aggregateByCinema = vi.fn(async (_filter: ReportFilter) => options?.cinemaRows ?? []);
  const listByMovie = vi.fn(async (params: MovieReportParams) => ({
    items: options?.movieRows ?? [],
    total: options?.movieTotal ?? options?.movieRows?.length ?? 0,
    page: params.page,
    limit: params.limit,
  }));
  const aggregateByTimeSlot = vi.fn(async (_filter: ReportFilter) => options?.timeSlotRows ?? []);
  const listTopConcessions = vi.fn(
    async (_params: ConcessionReportParams) => options?.concessionItems ?? [],
  );
  const cinemaExists = vi.fn(async (_id: string) => options?.cinemaExists ?? true);
  const trxRepo = {
    aggregateByDay,
    aggregateByCinema,
    listByMovie,
    aggregateByTimeSlot,
    listTopConcessions,
    cinemaExists,
  };
  const repo = { with: vi.fn(() => trxRepo) } as unknown as ReportsRepository;
  const db = {
    transaction: vi.fn(async (fn: (trx: unknown) => Promise<unknown>) => fn({})),
  } as unknown as Db;
  const clock = vi.fn(async () => options?.now ?? new Date('2026-12-20T06:00:00+07:00'));

  return {
    service: new ReportsService(db, repo, clock),
    aggregateByDay,
    aggregateByCinema,
    listByMovie,
    aggregateByTimeSlot,
    listTopConcessions,
    cinemaExists,
    db,
  };
}

describe('ReportsService', () => {
  it('denies staff without reports:read permission', async () => {
    const { service } = createFakeService();
    await expect(service.getOverview({}, staffAuth)).rejects.toThrow(ForbiddenException);
  });

  it('rejects a manager requesting another cinema with 404', async () => {
    const { service, aggregateByDay } = createFakeService();
    await expect(service.getOverview({ cinemaId: CINEMA_B }, managerAuth)).rejects.toThrow(
      ResourceNotFoundException,
    );
    expect(aggregateByDay).not.toHaveBeenCalled();
  });

  it('locks a manager to their assigned cinema when cinemaId is omitted', async () => {
    const { service, aggregateByDay } = createFakeService();
    await service.getOverview(
      { from: '2026-12-18', to: '2026-12-20', movieId: MOVIE_1 },
      managerAuth,
    );
    expect(aggregateByDay).toHaveBeenCalledWith({
      from: '2026-12-15',
      to: '2026-12-20',
      cinemaId: CINEMA_A,
      movieId: MOVIE_1,
    });
  });

  it('returns 404 when admin filters by an unknown cinema', async () => {
    const { service, aggregateByDay } = createFakeService({ cinemaExists: false });
    await expect(service.getOverview({ cinemaId: CINEMA_B }, adminAuth)).rejects.toThrow(
      ResourceNotFoundException,
    );
    expect(aggregateByDay).not.toHaveBeenCalled();
  });

  it('defaults to the last 7 business days and splits previous and current summaries', async () => {
    const rows: DailyReportRow[] = [
      {
        showDate: '2026-12-10',
        showtimeCount: 1,
        revenue: 500_000,
        ticketRevenue: 400_000,
        concessionRevenue: 100_000,
        retainedRevenue: 0,
        ticketsSold: 5,
        seatsSold: 5,
        capacity: 50,
        paidOrders: 2,
        cancelledOrders: 0,
      },
      {
        showDate: '2026-12-19',
        showtimeCount: 2,
        revenue: 230_000,
        ticketRevenue: 150_000,
        concessionRevenue: 34_000,
        retainedRevenue: 46_000,
        ticketsSold: 1,
        seatsSold: 2,
        capacity: 100,
        paidOrders: 1,
        cancelledOrders: 1,
      },
    ];
    // 02:00 Sunday belongs to Saturday 2026-12-19 business date.
    const { service, aggregateByDay } = createFakeService({
      rows,
      now: new Date('2026-12-20T02:00:00+07:00'),
    });

    const result = await service.getOverview({}, adminAuth);

    expect(aggregateByDay).toHaveBeenCalledWith({
      from: '2026-12-06',
      to: '2026-12-19',
      cinemaId: undefined,
      movieId: undefined,
    });
    expect(result.previous).toEqual({
      from: '2026-12-06',
      to: '2026-12-12',
      summary: {
        revenue: 500_000,
        ticketRevenue: 400_000,
        concessionRevenue: 100_000,
        retainedRevenue: 0,
        ticketsSold: 5,
        seatsSold: 5,
        capacity: 50,
        occupancyRate: 0.1,
        paidOrders: 2,
        cancelledOrders: 0,
      },
    });
    expect(result.summary).toEqual({
      revenue: 230_000,
      ticketRevenue: 150_000,
      concessionRevenue: 34_000,
      retainedRevenue: 46_000,
      ticketsSold: 1,
      seatsSold: 2,
      capacity: 100,
      occupancyRate: 0.02,
      paidOrders: 1,
      cancelledOrders: 1,
    });
    expect(result.byDay).toHaveLength(7);
    expect(result.byDay[0]).toEqual({
      date: '2026-12-13',
      revenue: null,
      ticketsSold: null,
      capacity: null,
      occupancyRate: null,
    });
    expect(result.byDay[6]).toEqual({
      date: '2026-12-19',
      revenue: 230_000,
      ticketsSold: 1,
      capacity: 100,
      occupancyRate: 0.02,
    });
  });

  it('returns null summaries when neither period has published screenings', async () => {
    const { service } = createFakeService({ rows: [] });
    const result = await service.getOverview({ from: '2026-12-18', to: '2026-12-19' }, adminAuth);
    expect(result.summary).toBeNull();
    expect(result.previous).toEqual({ from: '2026-12-16', to: '2026-12-17', summary: null });
    expect(result.byDay).toEqual([
      { date: '2026-12-18', revenue: null, ticketsSold: null, capacity: null, occupancyRate: null },
      { date: '2026-12-19', revenue: null, ticketsSold: null, capacity: null, occupancyRate: null },
    ]);
  });

  it('forbids managers and staff from calling getCinemas while allowing admins', async () => {
    const { service, aggregateByCinema, db } = createFakeService({
      cinemaRows: [
        {
          cinemaId: CINEMA_A,
          cinemaName: 'Cinema Q1',
          showtimeCount: 4,
          revenue: 0,
          ticketsSold: 0,
          seatsSold: 0,
          capacity: 40,
        },
      ],
    });

    await expect(service.getCinemas({}, managerAuth)).rejects.toThrow(ForbiddenException);
    await expect(service.getCinemas({}, staffAuth)).rejects.toThrow(ForbiddenException);
    expect(db.transaction).not.toHaveBeenCalled();

    const items = await service.getCinemas({ from: '2026-12-18', to: '2026-12-20' }, adminAuth);
    expect(aggregateByCinema).toHaveBeenCalledWith({
      from: '2026-12-18',
      to: '2026-12-20',
      cinemaId: undefined,
      movieId: undefined,
    });
    expect(items).toEqual([
      {
        cinemaId: CINEMA_A,
        cinemaName: 'Cinema Q1',
        showtimeCount: 4,
        revenue: 0,
        ticketsSold: 0,
        occupancyRate: 0,
      },
    ]);
  });

  it('scopes manager queries for movies, time-slots and concessions to their assigned cinema', async () => {
    const CONCESSION_1 = '44444444-4444-4444-8444-444444444444';
    const { service, listByMovie, aggregateByTimeSlot, listTopConcessions } = createFakeService({
      movieRows: [
        {
          movieId: MOVIE_1,
          movieTitle: 'Dune',
          posterUrl: 'https://image.example/dune.jpg',
          showtimeCount: 10,
          revenue: 8_200_000,
          ticketsSold: 80,
          seatsSold: 31,
          capacity: 100,
        },
      ],
      movieTotal: 3,
      timeSlotRows: [
        {
          weekday: 6,
          slot: 'evening',
          showtimeCount: 8,
          ticketsSold: 64,
          seatsSold: 62,
          capacity: 100,
        },
      ],
      concessionItems: [
        {
          concessionId: CONCESSION_1,
          name: 'Popcorn L',
          quantity: 45,
          revenue: 2_250_000,
        },
      ],
    });

    const moviesPage = await service.getMovies(
      { from: '2026-12-18', to: '2026-12-20', sort: 'ticketsSold', page: 2, limit: 1 },
      managerAuth,
    );
    expect(listByMovie).toHaveBeenCalledWith({
      from: '2026-12-18',
      to: '2026-12-20',
      cinemaId: CINEMA_A,
      movieId: undefined,
      sort: 'ticketsSold',
      page: 2,
      limit: 1,
    });
    expect(moviesPage).toEqual({
      items: [
        {
          movieId: MOVIE_1,
          movieTitle: 'Dune',
          posterUrl: 'https://image.example/dune.jpg',
          showtimeCount: 10,
          revenue: 8_200_000,
          ticketsSold: 80,
          occupancyRate: 0.31,
        },
      ],
      total: 3,
      page: 2,
      limit: 1,
    });

    const slots = await service.getTimeSlots({ from: '2026-12-18', to: '2026-12-20' }, managerAuth);
    expect(aggregateByTimeSlot).toHaveBeenCalledWith({
      from: '2026-12-18',
      to: '2026-12-20',
      cinemaId: CINEMA_A,
      movieId: undefined,
    });
    expect(slots).toEqual([
      {
        weekday: 6,
        slot: 'evening',
        showtimeCount: 8,
        ticketsSold: 64,
        occupancyRate: 0.62,
      },
    ]);

    const concessions = await service.getConcessions(
      { from: '2026-12-18', to: '2026-12-20', limit: 5 },
      managerAuth,
    );
    expect(listTopConcessions).toHaveBeenCalledWith({
      from: '2026-12-18',
      to: '2026-12-20',
      cinemaId: CINEMA_A,
      movieId: undefined,
      limit: 5,
    });
    expect(concessions).toEqual([
      {
        concessionId: CONCESSION_1,
        name: 'Popcorn L',
        quantity: 45,
        revenue: 2_250_000,
      },
    ]);

    await expect(
      service.getMovies({ cinemaId: CINEMA_B, sort: 'revenue', page: 1, limit: 20 }, managerAuth),
    ).rejects.toThrow(ResourceNotFoundException);
  });
});
