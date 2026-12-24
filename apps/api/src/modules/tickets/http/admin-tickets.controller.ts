import { scopeToCinema, type AuthContext } from '@/common/auth';
import { SuccessResponse } from '@repo/contracts';
import type { TicketVerificationService } from '../services/ticket-verification.service';
import type { VerifierScope } from '../services/tickets.policy';
import {
  toTicketCheckInDto,
  toVerifyTicketDto,
  type CheckInTicketBody,
  type VerifyTicketBody,
} from './tickets.dto';

function verifierScope(auth: AuthContext, showtimeId?: string): VerifierScope {
  return { cinemaId: scopeToCinema(auth) ?? null, showtimeId };
}

export class AdminTicketsController {
  constructor(private readonly verification: TicketVerificationService) {}

  async verify({ code, showtimeId }: VerifyTicketBody, auth: AuthContext) {
    const checked = await this.verification.verify(code, verifierScope(auth, showtimeId));
    return SuccessResponse.of(toVerifyTicketDto(checked));
  }

  async checkIn(id: string, { showtimeId }: CheckInTicketBody, auth: AuthContext) {
    const scope = verifierScope(auth, showtimeId);
    return SuccessResponse.of(
      toTicketCheckInDto(await this.verification.checkIn(id, scope, auth.userId)),
    );
  }
}
