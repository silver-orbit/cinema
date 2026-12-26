import { scopeToCinema, type AuthContext } from '@/common/auth';
import { todayInVietnam } from '@/common/calendar';
import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { AdminOrdersService } from '../services/admin-orders.service';
import {
  bookingDates,
  toAdminOrderDto,
  toAdminOrderRowDto,
  type ListAdminOrdersQuery,
} from './admin-orders.dto';

const scopeOf = (auth: AuthContext) => ({ cinemaId: scopeToCinema(auth) ?? null });

export class AdminOrdersController {
  constructor(private readonly orders: AdminOrdersService) {}

  async list(query: ListAdminOrdersQuery, auth: AuthContext) {
    const filter = { ...query, ...bookingDates(query, todayInVietnam()) };
    const page = await this.orders.list(scopeOf(auth), filter);
    return PaginatedResponse.of({ ...page, items: page.items.map(toAdminOrderRowDto) });
  }

  async get(id: string, auth: AuthContext) {
    return SuccessResponse.of(toAdminOrderDto(await this.orders.get(scopeOf(auth), id)));
  }

  async listPayments(id: string, auth: AuthContext, requestId?: string) {
    const attempts = await this.orders.listPayments(scopeOf(auth), id, requestId);
    return SuccessResponse.of(attempts);
  }
}
