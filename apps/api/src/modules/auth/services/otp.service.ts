import { createHmac, randomInt } from 'node:crypto';
import type { OtpConfig } from '@/config';
import {
  OtpAttemptsExceededException,
  OtpInvalidException,
  OtpResendTooSoonException,
} from '../auth.errors';
import type { OtpPurpose, OtpStore } from '../model/otp.model';

export const OTP_CODE_LENGTH = 6;
export const OTP_CODE_PATTERN = /^\d{6}$/;
export const OTP_TTL_SECONDS = 10 * 60;
export const OTP_TTL_MINUTES = OTP_TTL_SECONDS / 60;
export const OTP_COOLDOWN_SECONDS = 60;
export const OTP_MAX_ATTEMPTS = 5;

export type IssueOtpInput = {
  subject: string;
  purpose: OtpPurpose;
  /** Recipient email for email change or password reset, or password version for email verification. */
  target?: string;
};

export type VerifyOtpInput = {
  subject: string;
  purpose: OtpPurpose;
  code: string;
  /**
   * Answer a wrong, expired and discarded code alike with OTP_INVALID, so the reply never shows
   * whether a code existed. The code is still discarded after the last attempt.
   */
  uniformErrors?: boolean;
};

/** Issues and verifies 6-digit one-time codes in Redis. */
export class OtpService {
  readonly ttlSeconds = OTP_TTL_SECONDS;
  readonly ttlMinutes = OTP_TTL_MINUTES;

  constructor(
    private readonly store: OtpStore,
    private readonly config: OtpConfig,
  ) {}

  /** Stores only the HMAC-SHA256 digest and returns the raw 6-digit code to email. */
  async issueCode({ subject, purpose, target }: IssueOtpInput): Promise<string> {
    const code = newOtpCode();
    const result = await this.store.save({
      subject,
      purpose,
      codeHash: hashOtpCode(code, this.config.secret),
      target,
      ttlSeconds: OTP_TTL_SECONDS,
      cooldownSeconds: OTP_COOLDOWN_SECONDS,
    });

    if (result.status === 'cooldown') {
      throw new OtpResendTooSoonException({ retryAfterSeconds: result.retryAfterSeconds });
    }
    return code;
  }

  /**
   * Starts the resend cooldown as if a code were issued, but keeps the current code valid.
   * Lets a caller answer the same way without replacing a code the user may still type.
   */
  async holdCooldown({ subject, purpose }: Omit<IssueOtpInput, 'target'>): Promise<void> {
    const result = await this.store.holdCooldown({
      subject,
      purpose,
      cooldownSeconds: OTP_COOLDOWN_SECONDS,
    });
    if (result.status === 'cooldown') {
      throw new OtpResendTooSoonException({ retryAfterSeconds: result.retryAfterSeconds });
    }
  }

  /** Consumes a valid code once and returns `target` (if stored, e.g. for `email_change`). */
  async verifyCode({
    subject,
    purpose,
    code,
    uniformErrors = false,
  }: VerifyOtpInput): Promise<string | undefined> {
    const result = await this.store.verify({
      subject,
      purpose,
      codeHash: hashOtpCode(code, this.config.secret),
      maxAttempts: OTP_MAX_ATTEMPTS,
    });

    if (result.status === 'attempts_exceeded' && !uniformErrors)
      throw new OtpAttemptsExceededException();
    if (result.status !== 'valid') throw new OtpInvalidException();
    return result.target;
  }
}

export function formatOtpCode(value: number): string {
  return String(value).padStart(OTP_CODE_LENGTH, '0');
}

export function newOtpCode(): string {
  return formatOtpCode(randomInt(0, 10 ** OTP_CODE_LENGTH));
}

export function hashOtpCode(code: string, secret: string): string {
  return createHmac('sha256', secret).update(code).digest('hex');
}
