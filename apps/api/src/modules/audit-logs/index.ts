export { createAuditLogsModule, type AuditLogsModule } from './audit-logs.module';
export type {
  AuditAction,
  AuditChanges,
  AuditContext,
  NewAuditLog,
} from './model/audit-logs.model';
export type { AuditActor, AuditActors } from './services/audit-actors';
export type { AuditLogsService } from './services/audit-logs.service';
export { diffChanges } from './services/diff-changes';
