import { SuccessResponse } from '@repo/contracts';
import type { Request, Response } from 'express';
import type { RegistrationService } from '../services/registration.service';
import { clientInfo, logFailure } from './auth-request';
import {
  toAccessTokenDto,
  toRegisterDto,
  type AccessTokenResponse,
  type RegisterBody,
  type RegisterResponse,
  type ResendVerificationBody,
  type VerifyEmailBody,
} from './auth.dto';
import { setRefreshCookie } from './refresh-cookie';

export class AuthRegistrationController {
  constructor(private readonly registration: RegistrationService) {}

  async register(body: RegisterBody, req: Request): Promise<RegisterResponse> {
    const result = await this.registration
      .register({ ...body, requestId: req.id ? String(req.id) : undefined })
      .catch(logFailure(req, 'registration failed'));
    return SuccessResponse.of(toRegisterDto(result));
  }

  async verifyEmail(
    { email, code }: VerifyEmailBody,
    req: Request,
    res: Response,
  ): Promise<AccessTokenResponse> {
    const result = await this.registration
      .verifyEmail({ email, code, client: clientInfo(req) })
      .catch(logFailure(req, 'email verification failed'));
    setRefreshCookie(res, result);
    return SuccessResponse.of(toAccessTokenDto(result));
  }

  async resendVerification({ email }: ResendVerificationBody, req: Request): Promise<void> {
    await this.registration
      .resendVerification({ email, requestId: req.id ? String(req.id) : undefined })
      .catch(logFailure(req, 'verification email resend failed'));
  }
}
