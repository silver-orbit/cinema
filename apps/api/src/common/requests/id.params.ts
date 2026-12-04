import { z } from '@/openapi/zod';

/** `/:id` route params. */
export const idParamsSchema = z.object({ id: z.uuid() });
