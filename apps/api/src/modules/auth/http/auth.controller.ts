import { SuccessResponse } from '@repo/contracts';
import type { Request, Response } from 'express';
import { InvalidRefreshTokenException } from '../auth.errors';
import type { AuthService } from '../services/auth.service';
import type { GoogleSignInService } from '../services/google-sign-in.service';
import { clientInfo, logFailure } from './auth-request';
import {
  toAccessTokenDto,
  type AccessTokenResponse,
  type GoogleSignInBody,
  type LoginBody,
} from './auth.dto';
import { clearRefreshCookie, setRefreshCookie } from './refresh-cookie';

export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly google: GoogleSignInService,
  ) {}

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
}
