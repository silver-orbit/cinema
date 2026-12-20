import { z } from '@/openapi/zod';

/** `/:id` route params. */
export const idParamsSchema = z.object({ id: z.uuid() });

// Match PostgreSQL UUID keys in maps.
export const lowercaseIdParamsSchema = z.object({ id: z.uuid().toLowerCase() });
