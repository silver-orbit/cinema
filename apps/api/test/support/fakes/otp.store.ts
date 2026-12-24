import type {
  OtpPurpose,
  OtpStore,
  SaveOtpParams,
  SaveOtpResult,
  VerifyOtpParams,
  VerifyOtpResult,
} from '@/modules/auth/model/otp.model';

export type StoredFakeOtp = {
  codeHash: string;
  attempts: number;
  target?: string;
  expiresAtMs: number;
};

export type FakeOtpStore = OtpStore & {
  readonly saved: SaveOtpParams[];
  peek(purpose: OtpPurpose, subject: string): StoredFakeOtp | undefined;
};

export function createFakeOtpStore(): FakeOtpStore {
  const entries = new Map<string, StoredFakeOtp>();
  const cooldowns = new Map<string, number>();
  const saved: SaveOtpParams[] = [];

  const keyOf = (purpose: OtpPurpose, subject: string) => `${purpose}:${subject}`;

  return {
    saved,

    peek(purpose, subject) {
      const key = keyOf(purpose, subject);
      const entry = entries.get(key);
      if (!entry) return undefined;
      if (Date.now() >= entry.expiresAtMs) {
        entries.delete(key);
        return undefined;
      }
      return { ...entry };
    },

    async holdCooldown({ subject, purpose, cooldownSeconds }): Promise<SaveOtpResult> {
      const now = Date.now();
      const key = keyOf(purpose, subject);
      const cooldownUntil = cooldowns.get(key);
      if (cooldownUntil !== undefined && now < cooldownUntil) {
        return {
          status: 'cooldown',
          retryAfterSeconds: Math.max(1, Math.ceil((cooldownUntil - now) / 1000)),
        };
      }
      cooldowns.set(key, now + cooldownSeconds * 1000);
      return { status: 'saved' };
    },

    async save(params): Promise<SaveOtpResult> {
      const now = Date.now();
      const key = keyOf(params.purpose, params.subject);
      const cooldown = await this.holdCooldown(params);
      if (cooldown.status === 'cooldown') return cooldown;

      saved.push({ ...params });
      entries.set(key, {
        codeHash: params.codeHash,
        attempts: 0,
        ...(params.target !== undefined ? { target: params.target } : {}),
        expiresAtMs: now + params.ttlSeconds * 1000,
      });

      return { status: 'saved' };
    },

    async verify({
      subject,
      purpose,
      codeHash,
      maxAttempts,
    }: VerifyOtpParams): Promise<VerifyOtpResult> {
      const now = Date.now();
      const key = keyOf(purpose, subject);
      const entry = entries.get(key);

      if (!entry || now >= entry.expiresAtMs) {
        entries.delete(key);
        return { status: 'invalid' };
      }

      if (entry.codeHash === codeHash) {
        entries.delete(key);
        return entry.target !== undefined
          ? { status: 'valid', target: entry.target }
          : { status: 'valid' };
      }

      entry.attempts += 1;
      if (entry.attempts >= maxAttempts) {
        entries.delete(key);
        return { status: 'attempts_exceeded' };
      }

      return { status: 'invalid' };
    },
  };
}
