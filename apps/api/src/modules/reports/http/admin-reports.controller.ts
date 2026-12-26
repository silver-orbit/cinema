import type { AuthContext } from '@/common/auth';
import { SuccessResponse } from '@repo/contracts';
import type { ReportsService } from '../services/reports.service';
import { toReportOverviewDto, type ReportOverviewResponse, type ReportQuery } from './reports.dto';

export class AdminReportsController {
  constructor(private readonly reports: ReportsService) {}

  async overview(query: ReportQuery, auth: AuthContext): Promise<ReportOverviewResponse> {
    const overview = await this.reports.getOverview(query, auth);
    return SuccessResponse.of(toReportOverviewDto(overview));
  }
}
