import { errorDetailSchema, errorResponseSchema as responseSchema } from '@repo/contracts';
import { z } from '@/openapi/zod';
import { ERROR_CODE_HTTP_STATUS } from '@/common/errors/http-status';

// Every code is published as ErrorCode for generated clients.
const errorCodes = Object.keys(ERROR_CODE_HTTP_STATUS) as [string, ...string[]];

export const errorResponseSchema = z
  .object({
    ...responseSchema.shape,
    code: z.enum(errorCodes).openapi('ErrorCode'),
    errors: z.array(z.object(errorDetailSchema.shape).openapi('ErrorDetail')).optional(),
  })
  .openapi('ErrorResponse');
