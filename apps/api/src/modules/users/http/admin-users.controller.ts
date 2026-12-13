import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import {
  toUserAdminDto,
  type ListUsersQuery,
  type UserAdminPageResponse,
  type UserAdminResponse,
} from './users.dto';
import type { UsersService } from '../services/users.service';

export class AdminUsersController {
  constructor(private readonly users: UsersService) {}

  async list(query: ListUsersQuery): Promise<UserAdminPageResponse> {
    const page = await this.users.list(query);
    return PaginatedResponse.of({ ...page, items: page.items.map(toUserAdminDto) });
  }

  async get(id: string): Promise<UserAdminResponse> {
    return SuccessResponse.of(toUserAdminDto(await this.users.get(id)));
  }
}
