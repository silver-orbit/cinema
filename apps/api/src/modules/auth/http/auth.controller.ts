import { AppException } from '@repo/backend';
import { SuccessResponse } from '@repo/contracts';
import type { Request, Response } from 'express';
import type { AuthContext } from '@/common/auth';
import {
  toAccessTokenDto,
  toPasswordOptionsDto,
  toRegisterDto,
  type AccessTokenResponse,
  type ChangePasswordBody,
  type ForgotPasswordBody,
  type GoogleSignInBody,
  type LoginBody,
  type PasswordOptionsResponse,
  type RegisterBody,
  type RegisterResponse,
  type ResendVerificationBody,
  type ResetPasswordBody,
  type VerifyEmailBody,
} from './auth.dto';
import { InvalidRefreshTokenException } from '../auth.errors';
import type { ClientInfo } from '../model/auth.model';
import type { AuthService } from '../services/auth.service';
import type { GoogleSignInService } from '../services/google-sign-in.service';
import type { PasswordService } from '../services/password.service';
import type { RegistrationService } from '../services/registration.service';
import { clearRefreshCookie, setRefreshCookie } from './refresh-cookie';

function clientInfo(req: Request): ClientInfo {
  return {
    userAgent: req.get('user-agent')?.slice(0, 512) ?? null,
    ipAddress: req.ip ?? null,
  };
}

function logFailure(req: Request, message: string) {
  return (err: unknown): never => {
    if (err instanceof AppException) {
      req.log.warn({ code: err.code, ip: req.ip, requestId: req.id }, message);
    }
    throw err;
  };
}

export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly google: GoogleSignInService,
    private readonly password: PasswordService,
    private readonly registration: RegistrationService,
  ) {}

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

  async login(
    { email, password, remember }: LoginBody,
    req: Request,
    res: Response,
  ): Promise<AccessTokenResponse> {
    const result = await this.auth
      .login({ email, password, remember, client: clientInfo(req) })
      .catch(logFailure(req, 'login failed'));
    setRefreshCookie(res, result);
    return SuccessResponse.of(toAccessTokenDto(result));
  }

  async googleSignIn(
    { credential, remember }: GoogleSignInBody,
    req: Request,
    res: Response,
  ): Promise<AccessTokenResponse> {
    const result = await this.google
      .signIn({ credential, remember, client: clientInfo(req) })
      .catch(logFailure(req, 'google sign-in failed'));
    setRefreshCookie(res, result);
    return SuccessResponse.of(toAccessTokenDto(result));
  }

  async refresh(refreshToken: string | undefined, res: Response): Promise<AccessTokenResponse> {
    const result = await this.auth.refresh(refreshToken).catch((err: unknown) => {
      if (err instanceof InvalidRefreshTokenException) clearRefreshCookie(res);
      throw err;
    });
    setRefreshCookie(res, result);
    return SuccessResponse.of(toAccessTokenDto(result));
  }

  async logout(refreshToken: string | undefined, res: Response): Promise<void> {
    await this.auth.logout(refreshToken);
    clearRefreshCookie(res);
  }

  async logoutAll(userId: string, refreshToken: string | undefined, res: Response): Promise<void> {
    await this.auth.logoutAll(userId);
    // The cookie may belong to another account signed in since.
    if (await this.auth.ownsRefreshToken(userId, refreshToken)) clearRefreshCookie(res);
  }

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
