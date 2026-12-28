import type { AuthContext } from '@/common/auth';
import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { ReportsService } from '../services/reports.service';
import {
  toCinemaReportItemDto,
  toConcessionReportItemDto,
  toMovieReportItemDto,
  toReportOverviewDto,
  toTimeSlotReportItemDto,
  type CinemaReportResponse,
  type ConcessionReportQuery,
  type ConcessionReportResponse,
  type MovieReportPageResponse,
  type MovieReportQuery,
  type ReportOverviewResponse,
  type ReportQuery,
  type TimeSlotReportResponse,
} from './reports.dto';

export class AdminReportsController {
  constructor(private readonly reports: ReportsService) {}

  async overview(query: ReportQuery, auth: AuthContext): Promise<ReportOverviewResponse> {
    const overview = await this.reports.getOverview(query, auth);
    return SuccessResponse.of(toReportOverviewDto(overview));
  }

  async cinemas(query: ReportQuery, auth: AuthContext): Promise<CinemaReportResponse> {
    const items = await this.reports.getCinemas(query, auth);
    return SuccessResponse.of(items.map(toCinemaReportItemDto));
  }

  async movies(query: MovieReportQuery, auth: AuthContext): Promise<MovieReportPageResponse> {
    const page = await this.reports.getMovies(query, auth);
    return PaginatedResponse.of({
      ...page,
      items: page.items.map(toMovieReportItemDto),
    });
  }

  async timeSlots(query: ReportQuery, auth: AuthContext): Promise<TimeSlotReportResponse> {
    const items = await this.reports.getTimeSlots(query, auth);
    return SuccessResponse.of(items.map(toTimeSlotReportItemDto));
  }

  async concessions(
    query: ConcessionReportQuery,
    auth: AuthContext,
  ): Promise<ConcessionReportResponse> {
    const items = await this.reports.getConcessions(query, auth);
    return SuccessResponse.of(items.map(toConcessionReportItemDto));
  }
}
