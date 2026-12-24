import type { AuthContext } from '@/common/auth';
import { SuccessResponse, type BankAccount, type RequestRefund } from '@repo/contracts';
import type { RefundRequestsService } from '../services/refund-requests.service';
import type { BookingAccess } from '../services/refunds.ports';
import { toRefundView, type RefundResponse } from './refunds.dto';

type Caller = { auth: AuthContext | undefined; lookupToken: string | undefined };

export class RefundsController {
  constructor(
    private readonly requests: RefundRequestsService,
    private readonly access: BookingAccess,
  ) {}

  async request(
    orderId: string,
    body: RequestRefund,
    { auth, lookupToken }: Caller,
  ): Promise<RefundResponse> {
    const scope = await this.access.scope(auth, lookupToken);
    return SuccessResponse.of(toRefundView(await this.requests.request(scope, orderId, body)));
  }

  async submitAccount(
    { id, refundId }: { id: string; refundId: string },
    body: BankAccount,
    { auth, lookupToken }: Caller,
  ): Promise<RefundResponse> {
    const scope = await this.access.scope(auth, lookupToken);
    return SuccessResponse.of(
      toRefundView(await this.requests.submitAccount(scope, id, refundId, body)),
    );
  }
}
