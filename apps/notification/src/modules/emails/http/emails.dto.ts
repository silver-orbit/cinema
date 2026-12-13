import { sendEmailDtoSchema, type SendEmailDto } from '@repo/backend';
import { successResponseSchema } from '@repo/contracts';
import type { z } from 'zod';
import type { SendEmailResult } from '../services/emails.service';

export const sendEmailResponseSchema = successResponseSchema(sendEmailDtoSchema);
export type SendEmailResponse = z.infer<typeof sendEmailResponseSchema>;

export function toSendEmailDto(result: SendEmailResult): SendEmailDto {
  return { id: result.id };
}
