import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import {
  toUserDto,
  type ListUsersQuery,
  type UserPageResponse,
  type UserResponse,
} from './users.dto';
import type { UsersService } from '../services/users.service';

export class AdminUsersController {
  constructor(private readonly users: UsersService) {}

  async list(query: ListUsersQuery): Promise<UserPageResponse> {
    const page = await this.users.list(query);
    return PaginatedResponse.of({ ...page, items: page.items.map(toUserDto) });
  }

  async get(id: string): Promise<UserResponse> {
    return SuccessResponse.of(toUserDto(await this.users.get(id)));
  }
}
