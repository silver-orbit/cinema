import type { CookieOptions, Response } from 'express';
import { API_PREFIX } from '@/config';
import { z } from '@/openapi/zod';
import type { SignInResult } from '../services/auth.service';

export const REFRESH_COOKIE = 'refresh_token';

const COOKIE_OPTIONS: CookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'strict',
  path: `${API_PREFIX}/auth`,
};

/** Without "remember me" it is a browser-session cookie. */
export function setRefreshCookie(
  res: Response,
  { refreshToken, session }: Pick<SignInResult, 'refreshToken' | 'session'>,
) {
  res.cookie(REFRESH_COOKIE, refreshToken, {
    ...COOKIE_OPTIONS,
    ...(session.remember && { expires: session.absoluteExpiresAt }),
  });
}

export function clearRefreshCookie(res: Response) {
  res.clearCookie(REFRESH_COOKIE, COOKIE_OPTIONS);
}

export const setRefreshCookieHeaders = z.object({
  'Set-Cookie': z.string().openapi({
    description:
      `The new refresh token: \`${REFRESH_COOKIE}=<token>; Path=${COOKIE_OPTIONS.path}; HttpOnly; ` +
      'Secure; SameSite=Strict`, plus `Expires` when "remember me" is on. It replaces the previous one.',
  }),
});

export const clearRefreshCookieHeaders = z.object({
  'Set-Cookie': z.string().openapi({ description: `Clears \`${REFRESH_COOKIE}\`.` }),
});
