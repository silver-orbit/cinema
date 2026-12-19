import { SuccessResponse, type EditOrder } from '@repo/contracts';
import type { OrderOwner } from '../model/orders.model';
import type { EditOrderService } from '../services/edit-order.service';

export class EditOrderController {
  constructor(private readonly service: EditOrderService) {}
  async edit(owner: OrderOwner | undefined, id: string, input: EditOrder) {
    return SuccessResponse.of(await this.service.edit(owner, id, input));
  }
  cancel(owner: OrderOwner | undefined, id: string, version: number) {
    return this.service.cancel(owner, id, version);
  }
}
