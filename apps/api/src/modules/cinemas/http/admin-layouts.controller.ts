import type { AuthContext } from '@/common/auth';
import { SuccessResponse } from '@repo/contracts';
import type { LayoutService } from '../services/layout.service';
import { toLayoutDto, type LayoutResponse } from './layout.dto';

export class AdminLayoutsController {
  constructor(private readonly layouts: LayoutService) {}

  async get(id: string, auth: AuthContext): Promise<LayoutResponse> {
    return SuccessResponse.of(toLayoutDto(await this.layouts.getVersion(id, auth)));
  }
}
