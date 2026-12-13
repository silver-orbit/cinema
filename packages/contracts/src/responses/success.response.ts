import { z } from 'zod';

export function successResponseSchema<T extends z.ZodType>(data: T) {
  return z.object({
    success: z.literal(true),
    data,
    message: z.string(),
    timestamp: z.iso.datetime(),
  });
}

export class SuccessResponse<T> {
  readonly success = true;
  readonly data: T;
  readonly message: string;
  readonly timestamp = new Date().toISOString();

  private constructor(data: T, message: string) {
    this.data = data;
    this.message = message;
  }

  static of<T>(data: T, message = 'OK'): SuccessResponse<T> {
    return new SuccessResponse(data, message);
  }
}
