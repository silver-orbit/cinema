export const OTP_PURPOSES = [
  'email_verification',
  'password_reset',
  'email_change',
  // Guest booking lookup (#224)
  'booking_lookup',
] as const;
export type OtpPurpose = (typeof OTP_PURPOSES)[number];

export type SaveOtpParams = {
  /** Who the code belongs to: a user id, or the email hash for `booking_lookup`. */
  subject: string;
  purpose: OtpPurpose;
  /** HMAC-SHA256 hex digest; the store never sees the raw code. */
  codeHash: string;
  /** Recipient for email change/reset, or password version for verification. */
  target?: string;
  ttlSeconds: number;
  cooldownSeconds: number;
};

/** Starts the resend cooldown without touching a code that is still valid. */
export type HoldCooldownParams = {
  subject: string;
  purpose: OtpPurpose;
  cooldownSeconds: number;
};

export type SaveOtpResult = { status: 'saved' } | { status: 'cooldown'; retryAfterSeconds: number };

export type VerifyOtpParams = {
  subject: string;
  purpose: OtpPurpose;
  /** HMAC-SHA256 hex digest of the submitted code. */
  codeHash: string;
  maxAttempts: number;
};

export type VerifyOtpResult =
  { status: 'valid'; target?: string } | { status: 'invalid' } | { status: 'attempts_exceeded' };

export interface OtpStore {
  save(params: SaveOtpParams): Promise<SaveOtpResult>;
  holdCooldown(params: HoldCooldownParams): Promise<SaveOtpResult>;
  verify(params: VerifyOtpParams): Promise<VerifyOtpResult>;
}
