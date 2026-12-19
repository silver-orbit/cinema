import { z } from 'zod';

export const errorDetailSchema = z.object({
  field: z.string().optional(),
  resourceId: z.uuid().optional(),
  message: z.string(),
  code: z.string().optional(),
});

export type ErrorDetail = Readonly<z.infer<typeof errorDetailSchema>>;

export const errorResponseSchema = z.object({
  success: z.literal(false),
  message: z.string(),
  code: z.string(),
  errors: z.array(errorDetailSchema).optional(),
  timestamp: z.iso.datetime(),
  requestId: z.string().optional(),
});

export class ErrorResponse {
  readonly success = false;
  readonly message: string;
  readonly code: string;
  readonly errors?: ErrorDetail[];
  readonly timestamp = new Date().toISOString();
  readonly requestId?: string;

  constructor(code: string, message: string, errors?: ErrorDetail[], requestId?: string) {
    this.code = code;
    this.message = message;
    this.errors = errors;
    this.requestId = requestId;
  }
}
