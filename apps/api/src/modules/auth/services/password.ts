import bcrypt from 'bcrypt';

/** Required by the course. */
const BCRYPT_COST = 12;

export const PASSWORD_MIN_BYTES = 8;

/** bcrypt ignores the rest, so longer passwords are refused. */
export const PASSWORD_MAX_BYTES = 72;

/** Compared against for unknown emails, so they take as long as real ones. */
const DUMMY_HASH = '$2b$12$qk8IP3UQUUy1itcaDC/0keUti.w.wpTJ.z6DFiA8E.W/WYcHkE53m';

export function hashPassword(password: string): Promise<string> {
  if (Buffer.byteLength(password) > PASSWORD_MAX_BYTES) {
    throw new RangeError(`Password longer than ${PASSWORD_MAX_BYTES} bytes`);
  }
  return bcrypt.hash(password, BCRYPT_COST);
}

/** False for a null hash, after the same bcrypt work. */
export async function verifyPassword(password: string, hash: string | null): Promise<boolean> {
  const matches = await bcrypt.compare(password, hash ?? DUMMY_HASH);
  return hash !== null && matches;
}
