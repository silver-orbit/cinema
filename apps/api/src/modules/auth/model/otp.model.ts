export const OTP_PURPOSES = ['email_verification', 'password_reset', 'email_change'] as const;
export type OtpPurpose = (typeof OTP_PURPOSES)[number];

export type SaveOtpParams = {
  userId: string;
  purpose: OtpPurpose;
  /** HMAC-SHA256 hex digest; the store never sees the raw code. */
  codeHash: string;
  /** New email address for `email_change`. */
  target?: string;
  ttlSeconds: number;
  cooldownSeconds: number;
};

export type SaveOtpResult =
  | { status: 'saved' }
  | { status: 'cooldown'; retryAfterSeconds: number };

export type VerifyOtpParams = {
  userId: string;
  purpose: OtpPurpose;
  /** HMAC-SHA256 hex digest of the submitted code. */
  codeHash: string;
  maxAttempts: number;
};

export type VerifyOtpResult =
  | { status: 'valid'; target?: string }
  | { status: 'invalid' }
  | { status: 'attempts_exceeded' };

export interface OtpStore {
  save(params: SaveOtpParams): Promise<SaveOtpResult>;
  verify(params: VerifyOtpParams): Promise<VerifyOtpResult>;
}
