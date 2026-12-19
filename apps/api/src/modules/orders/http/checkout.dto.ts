import { checkoutSchema } from '@repo/contracts';
import { successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';

export const orderParams = z.object({ id: z.uuid().toLowerCase() });

export const checkoutResponse = successResponseSchema(checkoutSchema, 'CheckoutResponse');
export type CheckoutResponse = z.infer<typeof checkoutResponse>;
