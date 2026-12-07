import { AppException } from '@repo/backend';
import { SuccessResponse } from '@repo/contracts';
import type { Request, Response } from 'express';
import { toAccessTokenDto, type AccessTokenResponse, type LoginBody } from './auth.dto';
import { InvalidRefreshTokenException } from '../auth.errors';
import type { AuthService } from '../services/auth.service';
import { clearRefreshCookie, setRefreshCookie } from './refresh-cookie';

export class AuthController {
  constructor(private readonly auth: AuthService) {}

  async login(
    { email, password, remember }: LoginBody,
    req: Request,
    res: Response,
  ): Promise<AccessTokenResponse> {
    const client = {
      userAgent: req.get('user-agent')?.slice(0, 512) ?? null,
      ipAddress: req.ip ?? null,
    };
    const result = await this.auth
      .login({ email, password, remember, client })
      .catch((err: unknown) => {
        if (err instanceof AppException) {
          req.log.warn({ code: err.code, ip: req.ip, requestId: req.id }, 'login failed');
        }
        throw err;
      });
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
