export { createReportsModule, type ReportsModule } from './reports.module';
export type {
  DailyReportRow,
  ReportDateRange,
  ReportFilter,
  ReportMetrics,
  ReportOverview,
  ReportOverviewDay,
  ReportPreviousPeriod,
} from './model/reports.model';
export { ReportsRepository } from './model/reports.repository';
export {
  buildOverviewByDay,
  calculateOccupancyRate,
  currentBusinessDate,
  defaultReportDateRange,
  listBusinessDates,
  previousDateRange,
  resolveReportDateRange,
  summarizeDailyRows,
  validateReportDateRange,
} from './services/reports.policy';
export { ReportsService, type ReportFilterInput } from './services/reports.service';
export {
  reportMetricsDtoSchema,
  reportOverviewDayDtoSchema,
  reportOverviewDtoSchema,
  reportOverviewResponseSchema,
  reportQuerySchema,
  toReportMetricsDto,
  toReportOverviewDto,
  type ReportMetricsDto,
  type ReportOverviewDayDto,
  type ReportOverviewDto,
  type ReportOverviewResponse,
  type ReportQuery,
} from './http/reports.dto';
