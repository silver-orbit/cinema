import { SuccessResponse } from '@repo/contracts';
import type { Request } from 'express';
import type { AuthContext } from '@/common/auth';
import type { EmailChangeService } from '../services/email-change.service';
import type { ProfileService } from '../services/profile.service';
import {
  toMeDto,
  type ConfirmEmailChangeBody,
  type MeResponse,
  type RequestEmailChangeBody,
  type UpdateMeBody,
} from './me.dto';

export class MeController {
  constructor(
    private readonly profiles: ProfileService,
    private readonly emailChanges: EmailChangeService,
  ) {}

  async get(userId: string): Promise<MeResponse> {
    return SuccessResponse.of(toMeDto(await this.profiles.get(userId)));
  }

  async update(userId: string, body: UpdateMeBody): Promise<MeResponse> {
    return SuccessResponse.of(toMeDto(await this.profiles.update(userId, body)));
  }

  async requestEmailChange(
    { userId, role }: AuthContext,
    { newEmail }: RequestEmailChangeBody,
    req: Request,
  ): Promise<void> {
    await this.emailChanges.requestChange({
      userId,
      role,
      newEmail,
      requestId: req.id ? String(req.id) : undefined,
    });
  }

  async confirmEmailChange(
    { userId, role }: AuthContext,
    { code }: ConfirmEmailChangeBody,
  ): Promise<MeResponse> {
    const profile = await this.emailChanges.confirmChange({ userId, role, code });
    return SuccessResponse.of(toMeDto(profile));
  }
}
