import type { AuthContext } from '@/common/auth';
import type { Operator } from '@/modules/audit-logs';
import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { StaffRefund, StaffRefundsService } from '../services/staff-refunds.service';
import {
  toAdminRefundDto,
  toAdminRefundRowDto,
  type CompleteRefundBody,
  type EnterRefundAccountBody,
  type FailRefundBody,
  type ListAdminRefundsQuery,
} from './admin-refunds.dto';

const respond = (refund: StaffRefund) => SuccessResponse.of(toAdminRefundDto(refund));

export class AdminRefundsController {
  constructor(private readonly refunds: StaffRefundsService) {}

  async list({ q, ...query }: ListAdminRefundsQuery, auth: AuthContext) {
    const page = await this.refunds.list({ ...query, bookingCode: q }, auth);
    return PaginatedResponse.of({ ...page, items: page.items.map(toAdminRefundRowDto) });
  }

  async get(id: string, auth: AuthContext) {
    return respond(await this.refunds.get(id, auth));
  }

  async complete(id: string, { transactionRef, note }: CompleteRefundBody, operator: Operator) {
    return respond(
      await this.refunds.complete(id, { transactionRef, note: note || null }, operator),
    );
  }

  async fail(id: string, { reason }: FailRefundBody, operator: Operator) {
    return respond(await this.refunds.reportWrongAccount(id, reason, operator));
  }

  async enterAccount(
    id: string,
    { transferNote, ...account }: EnterRefundAccountBody,
    operator: Operator,
  ) {
    return respond(await this.refunds.enterAccount(id, { transferNote, account }, operator));
  }
}
