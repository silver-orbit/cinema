import type { AuthContext } from '@/common/auth';
import { SuccessResponse } from '@repo/contracts';
import type { Request } from 'express';
import type { PasswordService } from '../services/password.service';
import { logFailure } from './auth-request';
import {
  toPasswordOptionsDto,
  type ChangePasswordBody,
  type ForgotPasswordBody,
  type PasswordOptionsResponse,
  type ResetPasswordBody,
} from './auth.dto';

export class AuthPasswordController {
  constructor(private readonly password: PasswordService) {}

  async changePassword(
    { userId, sessionId }: AuthContext,
    { currentPassword, newPassword }: ChangePasswordBody,
    req: Request,
  ): Promise<void> {
    await this.password
      .changePassword({ userId, sessionId, currentPassword, newPassword })
      .catch(logFailure(req, 'password change failed'));
  }

  async getPasswordOptions({ userId }: AuthContext): Promise<PasswordOptionsResponse> {
    const result = await this.password.getOptions(userId);
    return SuccessResponse.of(toPasswordOptionsDto(result));
  }

  async forgotPassword({ email }: ForgotPasswordBody, req: Request): Promise<void> {
    await this.password
      .forgotPassword({ email, requestId: req.id ? String(req.id) : undefined })
      .catch(logFailure(req, 'forgot password request failed'));
  }

  async resetPassword(
    { email, code, newPassword }: ResetPasswordBody,
    req: Request,
  ): Promise<void> {
    await this.password
      .resetPassword({ email, code, newPassword })
      .catch(logFailure(req, 'password reset failed'));
  }
}
