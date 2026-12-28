import { ServiceUnavailableException } from '@repo/backend';
import type { RedisClient } from '@repo/backend/redis';
import { SERVICE_NAME } from '@/config';
import type {
  HoldCooldownParams,
  OtpPurpose,
  OtpStore,
  SaveOtpParams,
  SaveOtpResult,
  VerifyOtpParams,
  VerifyOtpResult,
} from './otp.model';

const VERIFY_OTP_SCRIPT = `
local storedHash = redis.call('HGET', KEYS[1], 'codeHash')
if not storedHash then
  return { 'INVALID' }
end

if storedHash == ARGV[1] then
  local target = redis.call('HGET', KEYS[1], 'target')
  redis.call('DEL', KEYS[1])
  if target then
    return { 'VALID', target }
  end
  return { 'VALID' }
end

local attempts = redis.call('HINCRBY', KEYS[1], 'attempts', 1)
if attempts >= tonumber(ARGV[2]) then
  redis.call('DEL', KEYS[1])
  return { 'ATTEMPTS_EXCEEDED' }
end

return { 'INVALID' }
`;

export class RedisOtpStore implements OtpStore {
  constructor(private readonly redis: RedisClient) {}

  async save({
    subject,
    purpose,
    codeHash,
    target,
    ttlSeconds,
    cooldownSeconds,
  }: SaveOtpParams): Promise<SaveOtpResult> {
    const codeKey = otpKey(purpose, subject);

    try {
      const cooldown = await this.holdCooldown({ subject, purpose, cooldownSeconds });
      if (cooldown.status === 'cooldown') return cooldown;

      const fields: Record<string, string> = {
        codeHash,
        attempts: '0',
        ...(target !== undefined ? { target } : {}),
      };
      // DEL clears any stale fields (such as a previous `target`) before writing the new hash.
      await this.redis
        .multi()
        .del(codeKey)
        .hSet(codeKey, fields)
        .expire(codeKey, ttlSeconds)
        .exec();
      return { status: 'saved' };
    } catch (cause) {
      if (cause instanceof ServiceUnavailableException) throw cause;
      throw new ServiceUnavailableException({ cause });
    }
  }

  async holdCooldown({
    subject,
    purpose,
    cooldownSeconds,
  }: HoldCooldownParams): Promise<SaveOtpResult> {
    const cdKey = cooldownKey(purpose, subject);
    try {
      const acquired = await this.redis.set(cdKey, '1', { NX: true, EX: cooldownSeconds });
      if (acquired) return { status: 'saved' };
      const ttl = await this.redis.ttl(cdKey);
      return { status: 'cooldown', retryAfterSeconds: Math.max(1, ttl) };
    } catch (cause) {
      throw new ServiceUnavailableException({ cause });
    }
  }

  async verify({
    subject,
    purpose,
    codeHash,
    maxAttempts,
  }: VerifyOtpParams): Promise<VerifyOtpResult> {
    try {
      const reply = await this.redis.eval(VERIFY_OTP_SCRIPT, {
        keys: [otpKey(purpose, subject)],
        arguments: [codeHash, String(maxAttempts)],
      });

      if (!Array.isArray(reply)) {
        throw new ServiceUnavailableException({ message: 'Unexpected Redis reply' });
      }

      const [status, target] = reply;
      if (status === 'VALID') {
        return typeof target === 'string' ? { status: 'valid', target } : { status: 'valid' };
      }
      if (status === 'ATTEMPTS_EXCEEDED') {
        return { status: 'attempts_exceeded' };
      }
      return { status: 'invalid' };
    } catch (cause) {
      if (cause instanceof ServiceUnavailableException) throw cause;
      throw new ServiceUnavailableException({ cause });
    }
  }
}

function otpKey(purpose: OtpPurpose, subject: string): string {
  return `${SERVICE_NAME}:otp:${purpose}:${subject}`;
}

function cooldownKey(purpose: OtpPurpose, subject: string): string {
  return `${SERVICE_NAME}:otp:cooldown:${purpose}:${subject}`;
}
