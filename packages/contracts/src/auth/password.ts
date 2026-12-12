import { z } from 'zod';

export const PASSWORD_MIN_BYTES = 8;
export const PASSWORD_MAX_BYTES = 72;

const utf8Encoder = new TextEncoder();
const utf8ByteLength = (value: string) => utf8Encoder.encode(value).length;

export const passwordSchema = z
  .string()
  .refine(
    (value) => utf8ByteLength(value) >= PASSWORD_MIN_BYTES,
    `Password must be at least ${PASSWORD_MIN_BYTES} bytes`,
  )
  .refine(
    (value) => utf8ByteLength(value) <= PASSWORD_MAX_BYTES,
    `Password must be at most ${PASSWORD_MAX_BYTES} bytes`,
  );
