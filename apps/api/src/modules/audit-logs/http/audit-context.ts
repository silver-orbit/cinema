import type { AuthContext } from '@/common/auth';
import type { Request } from 'express';
import type { AuditContext, Operator } from '../model/audit-logs.model';

export function auditContext({ userId }: AuthContext, req: Request): AuditContext {
  return { actorId: userId, ipAddress: req.ip, requestId: req.id ? String(req.id) : undefined };
}

export function operator(auth: AuthContext, req: Request): Operator {
  return { auth, actor: auditContext(auth, req) };
}
