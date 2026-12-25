import { scopeToCinema, type AuthContext } from '@/common/auth';
import { SuccessResponse } from '@repo/contracts';
import type { CounterScope } from '../model/orders.model';
import type { CounterService } from '../services/counter.service';
import {
  toConcessionCollectionDto,
  toCounterOrderDto,
  toPrintableTicketsDto,
  type LookupCounterOrderBody,
} from './counter.dto';

function counterScope(auth: AuthContext): CounterScope {
  return { cinemaId: scopeToCinema(auth) ?? null };
}

export class AdminCounterController {
  constructor(private readonly counter: CounterService) {}

  async lookup({ bookingCode }: LookupCounterOrderBody, auth: AuthContext) {
    const found = await this.counter.lookup(counterScope(auth), bookingCode);
    return SuccessResponse.of(toCounterOrderDto(found));
  }

  async tickets(id: string, auth: AuthContext) {
    const issued = await this.counter.printTickets(counterScope(auth), id);
    return SuccessResponse.of(toPrintableTicketsDto(issued));
  }

  async collect(id: string, auth: AuthContext) {
    const done = await this.counter.collectConcessions(counterScope(auth), id, auth.userId);
    return SuccessResponse.of(toConcessionCollectionDto(done));
  }
}
