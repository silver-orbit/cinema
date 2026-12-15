import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { Request } from 'express';
import type { AuthContext } from '@/common/auth';
import type { AuditContext } from '@/modules/audit-logs';
import {
  toUserAdminDto,
  type BanUserBody,
  type ChangeUserRoleBody,
  type ChangeUserCinemaBody,
  type CreateUserBody,
  type ResetUserPasswordBody,
  type UpdateUserBody,
  type ListUsersQuery,
  type UserAdminPageResponse,
  type UserAdminResponse,
} from './users.dto';
import type { UserAdminService } from '../services/user-admin.service';
import type { UsersService } from '../services/users.service';

function auditContext({ userId }: AuthContext, req: Request): AuditContext {
  return {
    actorId: userId,
    ipAddress: req.ip,
    requestId: req.id ? String(req.id) : undefined,
  };
}

export class AdminUsersController {
  constructor(
    private readonly users: UsersService,
    private readonly admin: UserAdminService,
  ) {}

  async list(query: ListUsersQuery): Promise<UserAdminPageResponse> {
    const page = await this.users.list(query);
    return PaginatedResponse.of({ ...page, items: page.items.map(toUserAdminDto) });
  }

  async get(id: string): Promise<UserAdminResponse> {
    return SuccessResponse.of(toUserAdminDto(await this.users.get(id)));
  }

  async create(body: CreateUserBody, auth: AuthContext, req: Request): Promise<UserAdminResponse> {
    const user = await this.admin.createEmployee(body, auditContext(auth, req));
    return SuccessResponse.of(toUserAdminDto(user));
  }

  async resetPassword(
    id: string,
    { newPassword }: ResetUserPasswordBody,
    auth: AuthContext,
    req: Request,
  ): Promise<void> {
    await this.admin.resetPassword(id, newPassword, auditContext(auth, req));
  }

  async update(
    id: string,
    body: UpdateUserBody,
    auth: AuthContext,
    req: Request,
  ): Promise<UserAdminResponse> {
    const user = await this.admin.update(id, body, auditContext(auth, req));
    return SuccessResponse.of(toUserAdminDto(user));
  }

  async changeCinema(
    id: string,
    { cinemaId }: ChangeUserCinemaBody,
    auth: AuthContext,
    req: Request,
  ): Promise<UserAdminResponse> {
    const user = await this.admin.changeCinema(id, cinemaId, auditContext(auth, req));
    return SuccessResponse.of(toUserAdminDto(user));
  }

  async changeRole(
    id: string,
    { role, cinemaId }: ChangeUserRoleBody,
    auth: AuthContext,
    req: Request,
  ): Promise<UserAdminResponse> {
    const user = await this.admin.changeRole(id, role, auditContext(auth, req), cinemaId);
    return SuccessResponse.of(toUserAdminDto(user));
  }

  async ban(
    id: string,
    body: BanUserBody,
    auth: AuthContext,
    req: Request,
  ): Promise<UserAdminResponse> {
    const user = await this.admin.ban(id, body?.reason, auditContext(auth, req));
    return SuccessResponse.of(toUserAdminDto(user));
  }

  async unban(id: string, auth: AuthContext, req: Request): Promise<UserAdminResponse> {
    const user = await this.admin.unban(id, auditContext(auth, req));
    return SuccessResponse.of(toUserAdminDto(user));
  }
}
