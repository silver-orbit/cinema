import { z } from '@/openapi/zod';

const noNul = (value: string) => !value.includes('\0');

/** Unknown keys are rejected so a client cannot believe it changed anything else. */
export const cancelShowtimeBody = z
  .strictObject({
    reason: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .refine(noNul, 'Must not contain a NUL character')
      .describe('Shown to staff and kept with the screening, for example "Projector failure".'),
    note: z
      .string()
      .trim()
      .max(2000)
      .refine(noNul, 'Must not contain a NUL character')
      .nullable()
      .optional()
      .describe('Internal detail. Blank is stored as null.'),
  })
  .openapi('CancelShowtimeRequest');
export type CancelShowtimeBody = z.infer<typeof cancelShowtimeBody>;
