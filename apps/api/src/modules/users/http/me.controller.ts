import { SuccessResponse } from '@repo/contracts';
import { toMeDto, type MeResponse, type UpdateMeBody } from './me.dto';
import type { ProfileService } from '../services/profile.service';

export class MeController {
  constructor(private readonly profiles: ProfileService) {}

  async get(userId: string): Promise<MeResponse> {
    return SuccessResponse.of(toMeDto(await this.profiles.get(userId)));
  }

  async update(userId: string, body: UpdateMeBody): Promise<MeResponse> {
    return SuccessResponse.of(toMeDto(await this.profiles.update(userId, body)));
  }
}
